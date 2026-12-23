import { createMarkdownProcessor, syntaxHighlightDefaults } from '@astrojs/markdown-remark';
// @ts-expect-error sanitize-html does not ship TypeScript declarations.
import sanitize from 'sanitize-html';
import remarkLegacyShortcodes from './remark-legacy-shortcodes.mjs';
import rehypeLegacyShortcodes from './rehype-legacy-shortcodes.mjs';
import rehypeImgAttrs from './rehype-img-attrs.mjs';

export interface LiveWorkspace {
  entries: (collection: 'posts' | 'notes') => unknown[];
  management?: { title: string; active: string; content: string; boot: Record<string, unknown> };
}

let renderer: ReturnType<typeof createMarkdownProcessor> | undefined;

export async function renderWorkspaceMarkdown(body: string) {
  renderer ??= createMarkdownProcessor({
    syntaxHighlight: syntaxHighlightDefaults,
    remarkPlugins: [remarkLegacyShortcodes],
    rehypePlugins: [rehypeLegacyShortcodes, rehypeImgAttrs],
  });
  const { code, metadata } = await (await renderer).render(body);
  return {
    headings: metadata.headings,
    html: sanitize(code, {
      allowedTags: [...sanitize.defaults.allowedTags, 'img', 'figure', 'figcaption', 'del', 'input'],
      allowedAttributes: {
        ...sanitize.defaults.allowedAttributes,
        '*': ['id', 'class'],
        img: ['src', 'alt', 'title', 'width', 'height', 'loading', 'decoding'],
        input: ['type', 'checked', 'disabled'],
      },
      transformTags: {
        img: (_tag: string, attrs: Record<string, string>) => ({
          tagName: 'img',
          attribs: { ...attrs, src: attrs.src?.replace(/^\/uploads\/([^/?#]+)$/, '/api/media/preview/$1') ?? '' },
        }),
      },
    }),
  };
}
