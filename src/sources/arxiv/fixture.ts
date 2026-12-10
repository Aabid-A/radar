// A recorded-shape arXiv Atom response (trimmed), so tests never call arXiv.
const entry = (id: string, title: string, cats: string[]) => `
  <entry>
    <id>http://arxiv.org/abs/${id}v2</id>
    <updated>2026-12-05T10:00:00Z</updated>
    <published>2026-12-04T09:00:00Z</published>
    <title>${title}</title>
    <summary>  An abstract &amp; more
    on two lines.  </summary>
    <author><name>Ada Lovelace</name></author>
    <author><name>Alan Turing</name></author>
    <link href="http://arxiv.org/abs/${id}v2" rel="alternate" type="text/html"/>
    <link title="pdf" href="http://arxiv.org/pdf/${id}v2" rel="related" type="application/pdf"/>
    ${cats.map((c) => `<category term="${c}" scheme="http://arxiv.org/schemas/atom"/>`).join("\n")}
  </entry>`;

export const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>ArXiv Query</title>
  ${entry("2412.00001", "Robots that\n   learn &lt;fast&gt;", ["cs.RO", "cs.SE"])}
  ${entry("2412.00002", "Second paper", ["cs.SE"])}
</feed>`;
