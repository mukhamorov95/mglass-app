import Link from "next/link";
import { Container } from "@/components/ui";

export default function NotFound() {
  return (
    <Container className="py-20">
      <h1 className="text-3xl font-bold tracking-tight">Такой страницы нет</h1>
      <p className="mt-3 text-muted">Возможно, она переехала. Начните с главной:</p>
      <div className="mt-6 flex flex-wrap gap-2">
        <Link href="/" className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white">Душевые перегородки</Link>
        <Link href="/razdvizhnye" className="rounded-full border border-line bg-card px-4 py-2 text-sm">Раздвижные</Link>
        <Link href="/kontakty" className="rounded-full border border-line bg-card px-4 py-2 text-sm">Контакты</Link>
      </div>
    </Container>
  );
}
