import { SITE } from "@/lib/site";

const PAGES = [
  { path: "", priority: 1, changeFrequency: "weekly" },
  { path: "/doctors", priority: 0.9, changeFrequency: "daily" },
  { path: "/signup", priority: 0.7, changeFrequency: "monthly" },
  { path: "/login", priority: 0.4, changeFrequency: "yearly" },
  { path: "/terms", priority: 0.3, changeFrequency: "yearly" },
  { path: "/privacy", priority: 0.3, changeFrequency: "yearly" },
];

export default function sitemap() {
  return PAGES.map(({ path, priority, changeFrequency }) => ({
    url: `${SITE.url}${path}`,
    changeFrequency,
    priority,
  }));
}
