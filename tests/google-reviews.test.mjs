import assert from "node:assert/strict";
import { test } from "node:test";
import { isGoogleReviewsRequest, loadGoogleReviews, profileLink } from "../lib/google-reviews-core.ts";

const team = "nikolas-projects-d3f14780";
const profile = { name: "Example business", placeId: "example-place", vercelProject: "example", vercelProjectId: "prj_example" };
const env = {
  NODE_ENV: "production",
  VERCEL: "1",
  VERCEL_ENV: "production",
  GOOGLE_REVIEWS_ENABLED: "true",
  GOOGLE_PLACE_ID: "places/example-place",
  GOOGLE_CLOUD_PROJECT: "cool-fridge-guys",
  GOOGLE_WORKLOAD_IDENTITY_PROVIDER: "projects/160889365703/locations/global/workloadIdentityPools/vercel-places/providers/vercel-oidc",
  GOOGLE_PLACES_SERVICE_ACCOUNT_EMAIL: "vercel-places-reviews@cool-fridge-guys.iam.gserviceaccount.com",
};
const claims = {
  iss: "https://oidc.vercel.com/" + team,
  aud: "https://vercel.com/" + team,
  owner_id: "team_pNK3YyBJt6a0Ux8lpwwIQDNU",
  project_id: profile.vercelProjectId,
  environment: "production",
  sub: "owner:" + team + ":project:example:environment:production",
  exp: Math.floor(Date.now() / 1000) + 60,
};
const token = (overrides = {}) => "header." + Buffer.from(JSON.stringify({ ...claims, ...overrides })).toString("base64url") + ".fixture";
const fixture = {
  rating: 4.5,
  userRatingCount: 12,
  reviews: [{
    name: "places/example-place/reviews/fixture",
    rating: 2,
    text: { text: "A mock review" },
    authorAttribution: {
      displayName: "Example Author",
      uri: "https://www.google.com/maps/contrib/1",
      photoUri: "https://lh3.googleusercontent.com/example",
    },
    googleMapsUri: "https://www.google.com/maps/reviews/example",
  }, {
    name: "missing attribution",
    rating: 5,
    text: { text: "Must not be shown" },
  }],
  attributions: [{ provider: "Example source", providerUri: "https://example.com/source" }],
};

function run({ overrides = {}, identityToken = token(), statuses = [200, 200, 200] } = {}) {
  const issues = [];
  const calls = [];
  const bodies = [{ access_token: "mock-federated" }, { accessToken: "mock-scoped" }, fixture];
  const request = async (url, options) => {
    const i = calls.length;
    calls.push({ url: String(url), ...options });
    return Response.json(bodies[i] ?? {}, { status: statuses[i] ?? 500 });
  };
  const result = loadGoogleReviews({
    env: { ...env, ...overrides },
    profile,
    identityToken,
    languageCode: "es",
    request,
    report: (issue) => issues.push(issue),
  });
  return { result, calls, issues };
}

test("federates with Google, requests Details once, and preserves the attribution", async () => {
  const { result, calls, issues } = run();
  const data = await result;
  assert.equal(calls.length, 3);
  assert.deepEqual(issues, []);
  assert.equal(calls[0].url, "https://sts.googleapis.com/v1/token");
  assert.match(calls[0].body.get("audience"), /vercel-places\/providers\/vercel-oidc$/);
  assert.deepEqual(JSON.parse(calls[1].body).scope, ["https://www.googleapis.com/auth/maps-platform.places.details"]);
  assert.equal(calls[2].url, "https://places.googleapis.com/v1/places/example-place?languageCode=es");
  assert.equal(calls[2].headers["X-Goog-User-Project"], "cool-fridge-guys");
  assert.ok(calls.every((call) => call.cache === "no-store" && call.redirect === "error"));
  assert.equal(data.reviews.length, 1);
  assert.equal(data.reviews[0].rating, 2);
  assert.equal(data.reviews[0].author, "Example Author");
  assert.equal(data.reviews[0].authorImage, fixture.reviews[0].authorAttribution.photoUri);
  assert.equal(data.reviews[0].authorUrl, fixture.reviews[0].authorAttribution.uri);
  assert.equal(data.reviews[0].sourceUrl, fixture.reviews[0].googleMapsUri);
  assert.deepEqual(data.attributions, [{ provider: "Example source", url: "https://example.com/source" }]);
});

for (const [label, overrides] of [
  ["disabled", { GOOGLE_REVIEWS_ENABLED: "false" }],
  ["preview", { VERCEL_ENV: "preview" }],
  ["development", { NODE_ENV: "development" }],
  ["test", { NODE_ENV: "test" }],
  ["build", { NEXT_PHASE: "phase-production-build" }],
  ["missing configuration", { GOOGLE_WORKLOAD_IDENTITY_PROVIDER: undefined }],
  ["wrong profile", { GOOGLE_PLACE_ID: "different-profile" }],
]) {
  test(label + " sends no requests", async () => {
    const { result, calls } = run({ overrides });
    assert.equal(await result, undefined);
    assert.equal(calls.length, 0);
    assert.equal(new URL(profileLink(profile)).searchParams.get("query_place_id"), profile.placeId);
  });
}

for (const [label, identityToken] of [
  ["malformed token", "broken"],
  ["unauthorized project", token({ project_id: "prj_unrelated" })],
  ["unauthorized environment", token({ environment: "preview" })],
  ["unauthorized owner", token({ owner_id: "other-team" })],
  ["invalid issuer", token({ iss: "https://oidc.vercel.com" })],
  ["invalid audience", token({ aud: "https://vercel.com/other-team" })],
  ["expired token", token({ exp: 1 })],
]) {
  test(label + " fails closed", async () => {
    const { result, calls, issues } = run({ identityToken });
    assert.equal(await result, undefined);
    assert.equal(calls.length, 0);
    assert.deepEqual(issues, [{ stage: "identity" }]);
  });
}

for (const [stage, statuses, expected] of [
  ["sts", [401], 1],
  ["oauth", [200, 403], 2],
  ["places", [200, 200, 403], 3],
  ["places", [200, 200, 429], 3],
  ["places", [200, 200, 503], 3],
]) {
  test(stage + " failure " + statuses.at(-1) + " does not retry", async () => {
    const { result, calls, issues } = run({ statuses });
    assert.equal(await result, undefined);
    assert.equal(calls.length, expected);
    assert.deepEqual(issues, [{ stage, status: statuses.at(-1) }]);
  });
}

test("only a deliberate same-origin browser POST can load reviews", () => {
  const url = "https://example.com/api/google-reviews?language=en";
  const headers = {
    origin: "https://example.com",
    "sec-fetch-site": "same-origin",
    "x-google-reviews": "visible",
    "user-agent": "Mozilla/5.0 Chrome/131.0.0.0",
  };
  const makeRequest = (overrides = {}, method = "POST") =>
    new Request(url, { method, headers: { ...headers, ...overrides } });

  assert.equal(isGoogleReviewsRequest(makeRequest()), true);
  const proxied = new Request("http://localhost:3000/api/google-reviews?language=en", {
    method: "POST",
    headers: { ...headers, host: "example.com", "x-forwarded-proto": "https" },
  });
  assert.equal(isGoogleReviewsRequest(proxied), true);
  assert.equal(isGoogleReviewsRequest(makeRequest({}, "GET")), false);
  for (const overrides of [
    { origin: "https://another.example.com" },
    { origin: "" },
    { "sec-fetch-site": "cross-site" },
    { "x-google-reviews": "" },
    { "next-router-prefetch": "1" },
    { "next-router-segment-prefetch": "/foo" },
    { "sec-purpose": "prefetch;prerender" },
    { "sec-purpose": "something", purpose: "prefetch" },
    { "user-agent": "Googlebot/2.1" },
    { "user-agent": "Mozilla/5.0 HeadlessChrome" },
    { "user-agent": "" },
  ]) {
    assert.equal(isGoogleReviewsRequest(makeRequest(overrides)), false, JSON.stringify(overrides));
  }
});
