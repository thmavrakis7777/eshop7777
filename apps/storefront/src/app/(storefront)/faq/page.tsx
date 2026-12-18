import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ContentPageView } from "@/components/content/ContentPageView";
import { getContentPage } from "@/lib/data/content-pages";
import { getSeoOverride } from "@/lib/data/seo";
import { deriveMetaDescription } from "@/lib/seo-text";
import { richBodyToPlainText } from "@/components/content/RichBody";
import { siteUrl } from "@/lib/site-config";
import { safeJsonLd } from "@/lib/json-ld";
import { faqFromBody } from "@/lib/faq-from-body";

const SLUG = "faq";
const PATH = "/faq";

export async function generateMetadata(): Promise<Metadata> {
  const page = await getContentPage(SLUG);
  if (!page) return {};

  const seo = await getSeoOverride("page", page.id);
  const title = seo?.seoTitle || page.title;
  const description = seo?.metaDescription || deriveMetaDescription(richBodyToPlainText(page.body));
  const path = seo?.canonicalUrl || PATH;
  const ogImage = seo?.socialImageUrl || page.imageUrl;

  return {
    title: seo?.seoTitle ? { absolute: seo.seoTitle } : title,
    description,
    alternates: { canonical: path },
    ...(seo?.robots === "noindex" ? { robots: { index: false, follow: true } } : {}),
    openGraph: {
      title: seo?.ogTitle || title,
      description: seo?.ogDescription || description,
      url: `${siteUrl}${path}`,
      ...(ogImage ? { images: [{ url: ogImage, alt: page.imageAlt ?? title }] } : {}),
    },
    ...(seo?.keywords ? { keywords: seo.keywords } : {}),
  };
}

export default async function FaqPage() {
  const page = await getContentPage(SLUG);
  if (!page) notFound();

  // FAQPage data built from the page's own ### questions, so it always
  // matches what the owner wrote (SEO-038). Not a rich result for shops any
  // more, but AI assistants and Google read the pairs.
  const faq = faqFromBody(page.body, richBodyToPlainText);
  const faqJsonLd = faq.length
    ? {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: faq.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: { "@type": "Answer", text: item.answer },
        })),
      }
    : null;

  return (
    <>
      {faqJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />}
      <ContentPageView page={page} path={PATH} />
    </>
  );
}
