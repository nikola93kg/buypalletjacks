const TEAM = "nikolas-projects-d3f14780";
const TEAM_ID = "team_pNK3YyBJt6a0Ux8lpwwIQDNU";
const ISSUER = "https://oidc.vercel.com/" + TEAM;
const AUDIENCE = "https://vercel.com/" + TEAM;
const PLACES_SCOPE = "https://www.googleapis.com/auth/maps-platform.places.details";
const BASE_MASK = [
  "rating",
  "userRatingCount",
  "attributions.provider",
  "attributions.providerUri",
  "reviews.name",
  "reviews.rating",
  "reviews.text.text",
  "reviews.authorAttribution.displayName",
  "reviews.authorAttribution.uri",
  "reviews.authorAttribution.photoUri",
  "reviews.googleMapsUri",
  "reviews.relativePublishTimeDescription",
];

export interface ReviewProfile {
  name: string;
  placeId: string;
  vercelProject: string;
  vercelProjectId: string;
}

export interface GoogleReview {
  id: string;
  author: string;
  authorUrl?: string;
  authorImage?: string;
  rating: number;
  text: string;
  date?: string;
  sourceUrl: string;
}

export interface GoogleReviewsData {
  reviews: GoogleReview[];
  overallRating?: number;
  totalReviews?: number;
  attributions: { provider: string; url?: string }[];
}

type Issue = { stage: "config" | "identity" | "sts" | "oauth" | "places"; status?: number };

export function profileLink(profile: ReviewProfile): string {
  return "https://www.google.com/maps/search/?" + new URLSearchParams({
    api: "1",
    query: profile.name,
    query_place_id: profile.placeId,
  });
}

export function reviewsEnabled(env: NodeJS.ProcessEnv): boolean {
  return env.GOOGLE_REVIEWS_ENABLED === "true"
    && env.NODE_ENV === "production"
    && env.VERCEL === "1"
    && env.VERCEL_ENV === "production";
}

export function isGoogleReviewsRequest(request: Request): boolean {
  const headers = request.headers;
  const url = new URL(request.url);
  // Next can use an internal URL behind the deployment proxy.
  const host = headers.get("host") ?? url.host;
  const protocol = headers.get("x-forwarded-proto") ?? url.protocol.slice(0, -1);
  const userAgent = headers.get("user-agent") ?? "";
  const prefetch = [headers.get("sec-purpose"), headers.get("purpose")]
    .some((value) => /\b(?:prefetch|prerender)\b/i.test(value ?? ""));

  return request.method === "POST"
    && headers.get("origin") === protocol + "://" + host
    && (!headers.has("sec-fetch-site") || headers.get("sec-fetch-site") === "same-origin")
    && headers.get("x-google-reviews") === "visible"
    && !headers.has("next-router-prefetch")
    && !headers.has("next-router-segment-prefetch")
    && !prefetch
    && userAgent.length > 0
    && !/(?:bot|crawler|spider|slurp|headless|lighthouse|facebookexternalhit|preview)/i.test(userAgent);
}

function expectedClaims(token: string, profile: ReviewProfile): boolean {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[2] || token.length > 8192) return false;
    const c = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    const now = Math.floor(Date.now() / 1000);

    // Google STS verifies the signature and enforces the provider condition.
    return c.iss === ISSUER
      && c.aud === AUDIENCE
      && c.owner_id === TEAM_ID
      && c.project_id === profile.vercelProjectId
      && c.environment === "production"
      && c.sub === "owner:" + TEAM + ":project:" + profile.vercelProject + ":environment:production"
      && typeof c.exp === "number" && c.exp > now
      && (c.nbf === undefined || (typeof c.nbf === "number" && c.nbf <= now));
  } catch {
    return false;
  }
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function httpsUrl(value: unknown): URL | undefined {
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url;
  } catch {
    // Omit malformed upstream links.
  }
}

function mapsLink(value: unknown): string | undefined {
  const url = httpsUrl(value);
  if (url && (["www.google.com", "maps.google.com"].includes(url.hostname) || url.hostname === "maps.app.goo.gl")) {
    return url.href;
  }
}

function avatarLink(value: unknown): string | undefined {
  const url = httpsUrl(value);
  if (url?.hostname.endsWith(".googleusercontent.com")) return url.href;
}

interface PlaceResponse {
  rating?: number;
  userRatingCount?: number;
  reviews?: {
    name?: string;
    rating?: number;
    text?: { text?: string };
    authorAttribution?: { displayName?: string; uri?: string; photoUri?: string };
    googleMapsUri?: string;
    relativePublishTimeDescription?: string;
  }[];
  attributions?: { provider?: string; providerUri?: string }[];
}

function rating(value: unknown): value is number {
  return typeof value === "number" && value >= 1 && value <= 5;
}

function mapPlace(data: PlaceResponse): GoogleReviewsData {
  const reviews: GoogleReview[] = [];
  for (const r of data.reviews?.slice(0, 5) ?? []) {
    const id = textValue(r.name);
    const author = textValue(r.authorAttribution?.displayName);
    const text = textValue(r.text?.text);
    const sourceUrl = mapsLink(r.googleMapsUri);
    if (!id || !author || !text || !sourceUrl || !rating(r.rating)) continue;
    reviews.push({
      id,
      author,
      text,
      sourceUrl,
      rating: r.rating,
      date: textValue(r.relativePublishTimeDescription),
      authorUrl: mapsLink(r.authorAttribution?.uri),
      authorImage: avatarLink(r.authorAttribution?.photoUri),
    });
  }

  const count = data.userRatingCount;
  return {
    reviews,
    overallRating: rating(data.rating) ? data.rating : undefined,
    totalReviews: typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : undefined,
    attributions: (data.attributions ?? []).flatMap((a) => {
      const provider = textValue(a.provider);
      return provider ? [{ provider, url: httpsUrl(a.providerUri)?.href }] : [];
    }),
  };
}

export async function loadGoogleReviews({
  env,
  profile,
  identityToken,
  languageCode,
  request = fetch,
  report,
}: {
  env: NodeJS.ProcessEnv;
  profile: ReviewProfile;
  identityToken: string | null;
  languageCode?: "en" | "es";
  request?: typeof fetch;
  report: (issue: Issue) => void;
}): Promise<GoogleReviewsData | undefined> {
  if (!reviewsEnabled(env) || env.NEXT_PHASE?.includes("build")) return;
  const quotaProject = env.GOOGLE_CLOUD_PROJECT;
  const provider = env.GOOGLE_WORKLOAD_IDENTITY_PROVIDER;
  const account = env.GOOGLE_PLACES_SERVICE_ACCOUNT_EMAIL;
  if (quotaProject !== "cool-fridge-guys"
      || provider !== "projects/160889365703/locations/global/workloadIdentityPools/vercel-places/providers/vercel-oidc"
      || account !== "vercel-places-reviews@cool-fridge-guys.iam.gserviceaccount.com"
      || env.GOOGLE_PLACE_ID?.replace(/^places\//, "") !== profile.placeId) {
    report({ stage: "config" });
    return;
  }
  if (!identityToken || !expectedClaims(identityToken, profile)) {
    report({ stage: "identity" });
    return;
  }

  let stage: Issue["stage"] = "sts";
  const signal = AbortSignal.timeout(5000);
  const options = { cache: "no-store", redirect: "error", signal } as const;
  try {
    const sts = await request("https://sts.googleapis.com/v1/token", {
      ...options,
      method: "POST",
      body: new URLSearchParams({
        audience: "//iam.googleapis.com/" + provider,
        grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
        requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
        scope: "https://www.googleapis.com/auth/cloud-platform",
        subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
        subject_token: identityToken,
      }),
    });
    if (!sts.ok) {
      report({ stage, status: sts.status });
      return;
    }
    const federatedToken = textValue((await sts.json()).access_token);
    if (!federatedToken) {
      report({ stage });
      return;
    }

    stage = "oauth";
    const oauth = await request(
      "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/" + account + ":generateAccessToken",
      {
        ...options,
        method: "POST",
        headers: { Authorization: "Bearer " + federatedToken, "Content-Type": "application/json" },
        body: JSON.stringify({ scope: [PLACES_SCOPE], lifetime: "300s" }),
      },
    );
    if (!oauth.ok) {
      report({ stage, status: oauth.status });
      return;
    }
    const accessToken = textValue((await oauth.json()).accessToken);
    if (!accessToken) {
      report({ stage });
      return;
    }

    stage = "places";
    const url = new URL("https://places.googleapis.com/v1/places/" + profile.placeId);
    if (languageCode) url.searchParams.set("languageCode", languageCode);
    const response = await request(url, {
      ...options,
      headers: {
        Authorization: "Bearer " + accessToken,
        "X-Goog-User-Project": quotaProject,
        "X-Goog-FieldMask": BASE_MASK.join(","),
      },
    });
    if (!response.ok) {
      report({ stage, status: response.status });
      return;
    }
    return mapPlace(await response.json());
  } catch {
    report({ stage });
  }
}
