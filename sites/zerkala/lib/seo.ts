import type { Metadata } from "next";
import type { StaticImageData } from "next/image";
import { SITE, abs } from "./site";

// Метаданные страницы. Пока сайт не открыт для индексации, каждая страница
// отдаёт noindex — дубль на *.vercel.app не должен попасть в выдачу раньше домена.
export function pageMetadata(opts: {
  path: string;
  title: string;
  description: string;
  image?: StaticImageData;
}): Metadata {
  const url = abs(opts.path);
  return {
    title: { absolute: opts.title },
    description: opts.description,
    alternates: { canonical: url },
    robots: SITE.indexable ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: {
      type: "website",
      locale: SITE.locale,
      siteName: SITE.name,
      url,
      title: opts.title,
      description: opts.description,
      images: opts.image ? [{ url: opts.image.src, width: opts.image.width, height: opts.image.height }] : undefined,
    },
  };
}

const ORG_ID = `${SITE.url}/#organization`;

export function organizationSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORG_ID,
    name: SITE.brand,
    legalName: SITE.legalName,
    taxID: SITE.inn,
    url: SITE.url,
    telephone: SITE.phone.display,
    address: {
      "@type": "PostalAddress",
      streetAddress: SITE.address.street,
      addressLocality: SITE.address.locality,
      addressRegion: SITE.address.region,
      addressCountry: "RU",
    },
    sameAs: [SITE.address.mapsUrl, SITE.profiles.twoGis],
    foundingDate: String(SITE.foundedYear),
    areaServed: [
      { "@type": "City", name: "Москва" },
      { "@type": "AdministrativeArea", name: "Московская область" },
    ],
  };
}

export function websiteSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE.name,
    url: SITE.url,
    inLanguage: "ru-RU",
    dateModified: SITE.contentUpdated,
    publisher: { "@id": ORG_ID },
  };
}

// Цена в Offer — только из движка расчёта (lib/prices), не руками; нет цены — нет Offer.
export function serviceSchema(opts: { name: string; serviceType: string; description: string; path: string; image?: string; lowPrice?: number }) {
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    name: opts.name,
    serviceType: opts.serviceType,
    description: opts.description,
    url: abs(opts.path),
    image: opts.image ? abs(opts.image) : undefined,
    provider: { "@id": ORG_ID },
    // Дата правки текстов сайта — сигнал свежести для поиска и нейросетей (GEO-аудит 09.12).
    dateModified: SITE.contentUpdated,
    offers: opts.lowPrice
      ? { "@type": "Offer", priceSpecification: { "@type": "PriceSpecification", minPrice: opts.lowPrice, priceCurrency: "RUB" } }
      : undefined,
    areaServed: [
      { "@type": "City", name: "Москва" },
      { "@type": "AdministrativeArea", name: "Московская область" },
    ],
  };
}

export function faqSchema(items: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((i) => ({
      "@type": "Question",
      name: i.q,
      acceptedAnswer: { "@type": "Answer", text: i.a },
    })),
  };
}

export function breadcrumbSchema(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: abs(item.path),
    })),
  };
}

export function readingSchema(path: string, headline: string, description: string, photos: {src: string; alt: string}[], datePublished?: string) {
  return {
    "@context": "https://schema.org", "@type": "Article", headline, description,
    mainEntityOfPage: abs(path), inLanguage: "ru-RU", datePublished,
    author: { "@id": ORG_ID }, publisher: { "@id": ORG_ID },
    image: photos.map(p => ({ "@type": "ImageObject", contentUrl: abs(p.src), caption: p.alt })),
  };
}
