export interface LibraryBundle {
  n: Record<string, string>;
  u: string;
  y: [number, number] | null;
  s: Array<{
    slug: string;
    year: number;
    label: string | null;
    date: string | null;
    files: Array<{ id: string; type: string; lang: string; pages: number | null }>;
  }>;
}

let loading: Promise<Record<string, LibraryBundle>> | null = null;

export function loadLibraryIndex(): Promise<Record<string, LibraryBundle>> {
  loading ??= fetch('/library-index.json')
    .then((r) => r.json())
    .then((d) => d.bundles)
    .catch((e) => {
      loading = null;
      throw e;
    });
  return loading;
}
