export default function manifest() {
  return {
    name: "Vitality",
    short_name: "Vitality",
    description:
      "Vitality is a healthcare community where members connect and manage their health.",
    start_url: "/home",
    scope: "/",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#00d8dc",
    icons: [
      {
        src: "/vitality-icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any maskable",
      },
      {
        src: "/vitality-icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any maskable",
      },
    ],
  };
}
