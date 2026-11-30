import { useEffect } from 'react';

export type PageSeoOptions = {
  title: string;
  description?: string;
  canonical?: string;
  jsonLd?: Record<string, unknown>;
};

export function usePageSeo({
  title,
  description,
  canonical,
  jsonLd,
}: PageSeoOptions) {
  useEffect(() => {
    document.title = title;

    if (description) {
      let meta = document.querySelector<HTMLMetaElement>(
        'meta[name="description"]',
      );
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = 'description';
        document.head.appendChild(meta);
      }
      meta.content = description;
    }

    if (canonical) {
      let link = document.querySelector<HTMLLinkElement>(
        'link[rel="canonical"]',
      );
      if (!link) {
        link = document.createElement('link');
        link.rel = 'canonical';
        document.head.appendChild(link);
      }
      link.href = canonical;
    }

    const scriptId = 'page-jsonld-schema';
    const existingScript = document.getElementById(scriptId);
    if (jsonLd) {
      const script =
        (existingScript as HTMLScriptElement | null) ??
        document.createElement('script');
      script.id = scriptId;
      script.type = 'application/ld+json';
      script.textContent = JSON.stringify(jsonLd);
      if (!existingScript) {
        document.head.appendChild(script);
      }
    } else if (existingScript) {
      existingScript.remove();
    }
  }, [title, description, canonical, jsonLd]);
}
