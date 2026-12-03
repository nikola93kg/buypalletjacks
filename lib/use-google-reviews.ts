"use client";

import { useEffect, useRef, useState } from "react";
import type { GoogleReviewsData } from "./google-reviews-core";

type AnalyticsWindow = Window & {
  gtag?: (command: "event", name: string, parameters: { send_to: string }) => void;
};

export function useGoogleReviews(enabled: boolean, languageCode: "en" | "es") {
  const attempted = useRef(false);
  const [data, setData] = useState<GoogleReviewsData>();

  useEffect(() => {
    const section = document.getElementById("reviews");
    if (!section || attempted.current || !("IntersectionObserver" in window)) return;

    let inViewport = false;
    const onVisible = () => {
      if (!inViewport || document.visibilityState !== "visible" || attempted.current) return;
      attempted.current = true;
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisible);

      (window as AnalyticsWindow).gtag?.("event", "google_reviews_view", { send_to: "G-TTV25THJJH" });
      if (!enabled) return;

      void fetch("/api/google-reviews?language=" + languageCode, {
        method: "POST",
        headers: { "X-Google-Reviews": "visible" },
        mode: "same-origin",
        cache: "no-store",
        redirect: "error",
      }).then(async (response) => {
        if (response.status === 200) {
          setData(await response.json());
        }
      }).catch(() => {
        // Keep the profile link visible if the request fails.
      });
    };

    const observer = new IntersectionObserver(([entry]) => {
      inViewport = entry.isIntersecting;
      onVisible();
    });
    observer.observe(section);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, languageCode]);

  return data;
}
