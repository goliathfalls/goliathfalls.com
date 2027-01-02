/** The recordings that lie in `assets/sound/`, each with its address in this build. */
export const PACKS: Record<string, string | undefined> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("../../assets/sound/*.pack", {
      query: "?url",
      import: "default",
      eager: true,
    }),
  ).map(([path, address]) => [path.replace(/^.*\/(.+)\.pack$/, "$1"), address]),
);
