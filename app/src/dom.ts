// A file of this application as an absolute URL. A relative url() inside a
// CSS custom property resolves against the stylesheet (assets/), not the
// page, so backgrounds are given absolute.
export const asset = (path: string) => new URL(path, document.baseURI).href
