import { describe, expect, it } from "vitest";
import { classifyTrafficSource, normalizeTrafficSource, trafficSourceLabel } from "./traffic-source";

const own = "www.mavrakishome.gr";
const c = (referrer: string, search = "") => classifyTrafficSource({ referrer, search, ownHost: own });

describe("classifyTrafficSource", () => {
  it("names search engines, social, AI", () => {
    expect(c("https://www.google.gr/")).toBe("google");
    expect(c("https://www.google.com/search?q=x")).toBe("google");
    expect(c("https://gemini.google.com/app")).toBe("ai:gemini");
    expect(c("https://chatgpt.com/")).toBe("ai:chatgpt");
    expect(c("https://l.facebook.com/")).toBe("facebook");
    expect(c("https://www.instagram.com/")).toBe("instagram");
    expect(c("https://www.bing.com/")).toBe("bing");
  });
  it("direct with no referrer, null for own pages", () => {
    expect(c("")).toBe("direct");
    expect(c("https://www.mavrakishome.gr/kouzina")).toBeNull();
    expect(c("https://mavrakishome.gr/")).toBeNull();
  });
  it("campaign tags win over the referrer", () => {
    expect(c("https://www.google.gr/", "?utm_source=Newsletter Dec")).toBe("utm:newsletterdec");
    expect(c("https://www.google.gr/", "?gclid=abc")).toBe("google-ads");
    expect(c("", "?fbclid=abc")).toBe("facebook");
  });
  it("other sites keep their host", () => {
    expect(c("https://www.skroutz.gr/s/123")).toBe("ref:skroutz.gr");
  });
});

describe("normalize + label", () => {
  it("strips anything unexpected", () => {
    expect(normalizeTrafficSource("<script>")).toBe("script");
    expect(normalizeTrafficSource(42)).toBeNull();
    expect(normalizeTrafficSource("")).toBeNull();
  });
  it("labels in Greek", () => {
    expect(trafficSourceLabel(null)).toBe("Άγνωστη");
    expect(trafficSourceLabel("ref:skroutz.gr")).toBe("Σύνδεσμος από skroutz.gr");
  });
});
