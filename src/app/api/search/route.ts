import { source } from '@/lib/source';
import { createSearchAPI, type AdvancedIndex } from 'fumadocs-core/search/server';
import { extname, basename } from 'node:path';
import type { InferPageType } from 'fumadocs-core/source';

// statically cached
export const revalidate = false;

function shouldIndexPage(url: string): boolean {
  // Exclude zkEVM from search indexing to keep the static Orama export under CF Workers limits.
  // zkEVM is intentionally de-emphasized and extremely large.
  return !url.startsWith('/tools/zkevm');
}

type Page = InferPageType<typeof source>;

async function getStructuredData(page: Page): Promise<AdvancedIndex['structuredData']> {
  const data = page.data as unknown as {
    structuredData?: AdvancedIndex['structuredData'];
    load?: () => Promise<{ structuredData?: AdvancedIndex['structuredData'] }>;
  };

  let structuredData = data.structuredData;
  if (!structuredData && typeof data.load === 'function') {
    structuredData = (await data.load())?.structuredData;
  }

  if (!structuredData) {
    throw new Error(
      `Cannot find structured data for page ${page.url}. This is required for advanced search indexing.`,
    );
  }

  return structuredData;
}

async function buildIndex(page: Page): Promise<AdvancedIndex> {
  // Mirror fumadocs-core's defaultBuildIndex, but allow filtering.
  // We keep structuredData so Orama can build its advanced index.
  const structuredData = await getStructuredData(page);

  return {
    id: page.url,
    title: page.data.title ?? basename(page.path, extname(page.path)),
    description: page.data.description,
    url: page.url,
    structuredData,
  };
}

export const { staticGET: GET } = createSearchAPI('advanced', {
  language: 'english',
  indexes: async () => {
    const pages = source.getPages().filter((p) => shouldIndexPage(p.url));
    return Promise.all(pages.map((p) => buildIndex(p)));
  },
});

// export const { GET } = createFromSource(source, {
//   // https://docs.orama.com/docs/orama-js/supported-languages
//   language: 'english',
// });
