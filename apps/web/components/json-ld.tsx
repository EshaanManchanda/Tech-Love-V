// "<" becomes the JSON escape backslash-u003c, so a "</script>" inside any string value can't close the tag early.
// (Written as "\\" + "u003c": a literal "<" in source is just "<" again, which escaped nothing.)
const LT_ESCAPE = "\\" + "u003c";

export function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, LT_ESCAPE) }} />;
}
