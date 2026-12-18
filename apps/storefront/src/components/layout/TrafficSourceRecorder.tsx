"use client";

import { useEffect } from "react";
import { classifyTrafficSource, TRAFFIC_SOURCE_KEY } from "@/lib/traffic-source";

/**
 * Records where this tab's visit came from, once, on the first page that
 * loads. See lib/traffic-source.ts for what is kept and why.
 */
export function TrafficSourceRecorder() {
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(TRAFFIC_SOURCE_KEY)) return;
      const source = classifyTrafficSource({
        referrer: document.referrer,
        search: window.location.search,
        ownHost: window.location.hostname,
      });
      if (source) window.sessionStorage.setItem(TRAFFIC_SOURCE_KEY, source);
    } catch {
      // Storage blocked: the order simply shows «Άγνωστη».
    }
  }, []);
  return null;
}
