import Link from "next/link";
import { readings, type Reading } from "@/content/readings";
import { abs, SITE } from "@/lib/site";
import { breadcrumbSchema, pageMetadata } from "@/lib/seo";
import { Breadcrumbs, Container, JsonLd } from "./ui";

function crumbs(id: Reading) {
  const r = readings[id];
  return [{ name: "Душевые перегородки", path: "/" }, r.path.startsWith("/raboty/") ? {name:"Наши работы",path:"/raboty"} : {name:"Вопросы",path:"/vopros"}, {name:r.title,path:r.path}];
}

export function articleMeta(id: Reading, description: string) {
  const r = readings[id];
  const base = pageMetadata({ ...r, image: undefined, description });
  return { ...base, openGraph: { ...base.openGraph, type: "article" as const, images: [{ url: abs(r.image), alt: r.caption }] } };
}

export function ArticleData({ id }: { id: Reading }) {
  const r = readings[id];
  const org = { "@type": "Organization", "@id": abs("/#organization"), name: SITE.brand, url: SITE.url };
  return <JsonLd data={[breadcrumbSchema(crumbs(id)), {
    "@context": "https://schema.org", "@type": "Article", headline: r.title, inLanguage:"ru-RU",
    mainEntityOfPage: abs(r.path), url: abs(r.path), author: org, publisher: org,
    dateModified: r.date, image: { "@type": "ImageObject", contentUrl: abs(r.image), url: abs(r.image), caption: r.caption }
  }]} />;
}

export function Related({ ids }: { ids: Reading[] }) {
  return <Container className="my-8"><section aria-label="Статьи и проекты" className="grid gap-3 sm:grid-cols-2">
    {ids.map(id => { const r = readings[id]; return <Link key={id} href={r.path} className="rounded-2xl border border-line bg-card p-5 hover:border-ink">
      <span className="text-xs font-semibold uppercase tracking-wide text-brass">{r.path.startsWith("/raboty/") ? "Наш проект" : "Разбор"}</span>
      <span className="mt-2 block text-lg font-semibold">{r.title} →</span>
      <span className="mt-1 block text-sm text-muted">{r.caption}</span>
    </Link>; })}
  </section></Container>;
}

export function Story({ id, intro, children, related, service }: { id: Reading; intro: string; children: React.ReactNode; related: Reading[]; service: string }) {
  const r = readings[id];
  return <>
    <ArticleData id={id}/>
    <Container className="max-w-3xl">
      <Breadcrumbs items={crumbs(id)}/>
      <article className="mt-8 space-y-5 text-lg leading-relaxed [&_h2]:mt-9 [&_h2]:text-2xl [&_h2]:font-semibold [&_a]:underline [&_a]:underline-offset-4">
        <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-5xl">{r.title}</h1>
        <p className="text-xl text-muted">{intro}</p>
        <figure>
          <img className="max-h-[65vh] w-full rounded-2xl bg-card object-contain" src={r.image} alt={r.caption} width="760" height="840"/>
          <figcaption className="mt-2 text-sm text-muted">{r.caption}</figcaption>
        </figure>
        {children}
      </article>
      <Link href={service+"#zayavka"} className="mt-8 inline-flex rounded-full bg-ink px-6 py-4 font-semibold text-white">Рассчитать по своим размерам →</Link>
    </Container>
    <Related ids={related}/>
  </>;
}
