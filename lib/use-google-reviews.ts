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

    const analyticsWindow = window as AnalyticsWindow;
    const trackView = () => {
      analyticsWindow.gtag?.("event", "reviews_section_view", { send_to: "G-TTV25THJJH" });
    };
    let inViewport = false;
    const onVisible = () => {
      if (!inViewport || document.visibilityState !== "visible" || attempted.current) return;
      attempted.current = true;
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisible);

      if (analyticsWindow.gtag) {
        trackView();
      } else {
        window.addEventListener("reviews-analytics-ready", trackView, { once: true });
      }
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
      window.removeEventListener("reviews-analytics-ready", trackView);
    };
  }, [enabled, languageCode]);

  return data;
}
