const DEFAULT_REDIRECT = "/home";

export function getSafeRedirect(value) {
  if (typeof value !== "string" || !value.startsWith("/")) {
    return DEFAULT_REDIRECT;
  }
  const hasUnsafeCharacter = Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return character === "\\" || code < 0x20 || code === 0x7f;
  });
  if (value.startsWith("//") || hasUnsafeCharacter) {
    return DEFAULT_REDIRECT;
  }
  return value;
}
