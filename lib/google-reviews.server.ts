import "server-only";
import {
  loadGoogleReviews,
  profileLink,
  reviewsEnabled,
  type ReviewProfile,
} from "./google-reviews-core";

const profile: ReviewProfile = {
  name: "Buy Pallet Jacks",
  placeId: "ChIJhSDznPSxD4gRCU4-y7E0-Vc",
  vercelProject: "buypalletjacks",
  vercelProjectId: "prj_USxUv1g88dEvtIbZbJAr0Bss1aj8",
};

export const googleBusinessUrl = profileLink(profile);

export function googleReviewsEnabled() {
  return reviewsEnabled(process.env);
}

export function getGoogleReviews(headers: Headers, languageCode: "en" | "es") {
  return loadGoogleReviews({
    env: process.env,
    profile,
    identityToken: headers.get("x-vercel-oidc-token"),
    languageCode,
    report: ({ stage, status }) => console.warn("Google Reviews unavailable", { stage, status }),
  });
}
