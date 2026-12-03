import { isGoogleReviewsRequest } from "@/lib/google-reviews-core";
import { getGoogleReviews } from "@/lib/google-reviews.server";

const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (!isGoogleReviewsRequest(request)) {
    return new Response(null, { status: 403, headers });
  }

  const languageCode = new URL(request.url).searchParams.get("language");
  if (languageCode !== "en") {
    return new Response(null, { status: 400, headers });
  }

  const data = await getGoogleReviews(request.headers, languageCode);
  return data ? Response.json(data, { headers }) : new Response(null, { status: 204, headers });
}
