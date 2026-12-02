import "server-only";
import { headers } from "next/headers";
import { connection } from "next/server";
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

export async function getGoogleReviews(languageCode: "en" | "es" = "en") {
  if (!reviewsEnabled(process.env)) return;

  // Stop prerendering here. Only a Vercel function request supplies the identity token.
  await connection();
  const identityToken = (await headers()).get("x-vercel-oidc-token");
  return loadGoogleReviews({
    env: process.env,
    profile,
    identityToken,
    languageCode,
    report: ({ stage, status }) => console.warn("Google Reviews unavailable", { stage, status }),
  });
}
