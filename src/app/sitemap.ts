import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  // The standalone and embedded routes share one canonical game page.
  return [
    {
      url: 'https://snowcraft-omega.vercel.app/',
      changeFrequency: 'monthly',
      priority: 1.0,
    },
  ];
}
