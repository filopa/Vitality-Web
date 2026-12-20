import { SITE } from "@/lib/site";

export default function robots() {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",
          "/admin",
          "/home",
          "/chat",
          "/records",
          "/notifications",
          "/settings",
          "/profile/edit",
          "/complete-profile",
        ],
      },
    ],
    sitemap: `${SITE.url}/sitemap.xml`,
  };
}
