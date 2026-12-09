// Paths inside a project, always with "/": the backend hands them over that way on every system.

/** The last part of a path: `src/app.ts` → `app.ts`. */
export const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** The folder a path is in, relative like the path; `""` for one at the top. */
export const parentOf = (path: string): string => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
