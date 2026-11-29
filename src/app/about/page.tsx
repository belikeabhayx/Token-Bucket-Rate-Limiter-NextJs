import Link from "next/link";
import type { Metadata } from "next";
import { SITE_CONFIG, SITE_URL, serializeJsonLd } from "@/lib/site";

const ABOUT_DESCRIPTION =
  "About Abhay Chauhan, Manifest V3 Chrome Extension & Next.js Full-Stack Engineer, and the creator of Token Bucket Rate Limiter Lab.";

export const metadata: Metadata = {
  title: "About Abhay Chauhan",
  description: ABOUT_DESCRIPTION,
  alternates: {
    canonical: "/about",
  },
  openGraph: {
    type: "profile",
    url: `${SITE_URL}/about`,
    title: "About Abhay Chauhan | Rate Limiter Lab",
    description: ABOUT_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: "About Abhay Chauhan | Rate Limiter Lab",
    description: ABOUT_DESCRIPTION,
    creator: SITE_CONFIG.author.twitter,
  },
};

const FEATURED_WORK = [
  {
    title: "Borderly v2.0.0",
    tag: "Chrome Extension · MV3",
    description:
      "Local-first Manifest V3 Chrome Extension for DOM layout inspection, CSS export, WCAG contrast checks, 173+ tech stack detection, and Web Vitals auditing.",
    href: "https://borderly.abhxy.com",
    linkLabel: "borderly.abhxy.com",
  },
  {
    title: "Marine Part System",
    tag: "Next.js 16 · Headless Commerce",
    description:
      "Multilingual headless WooCommerce storefront across 4 locales (EN, DE, NL, ES) engineered for <120ms cached TTFB and EU B2B VIES reverse-charge support.",
    href: "https://abhxy.com/work/marine-part-system",
    linkLabel: "Read case study",
  },
  {
    title: "Province Immigration",
    tag: "Payload CMS 3 · Next.js 15",
    description:
      "Full-stack PostgreSQL + Payload CMS platform featuring 33 collections, 13 immigration points calculators, on-demand ISR, and 159 legacy 301 redirects.",
    href: "https://abhxy.com/work/province-immigration",
    linkLabel: "Read case study",
  },
] as const;

const SKILLS = [
  "TypeScript",
  "Next.js",
  "React 19",
  "Node.js",
  "Tailwind CSS",
  "Chrome Extensions (MV3)",
  "Redis",
  "PostgreSQL",
  "Payload CMS",
  "Drizzle ORM",
  "Vitest",
] as const;

const SOCIAL_LINKS = [
  { label: "Portfolio", value: "abhxy.com", href: "https://abhxy.com" },
  { label: "GitHub", value: "@belikeabhayx", href: "https://github.com/belikeabhayx" },
  { label: "LinkedIn", value: "belikeabhayx", href: "https://www.linkedin.com/in/belikeabhayx" },
  { label: "X / Twitter", value: "@belikeabhayx", href: "https://x.com/belikeabhayx" },
  { label: "Email", value: "abhay.jsx@gmail.com", href: "mailto:abhay.jsx@gmail.com" },
] as const;

export default function AboutPage() {
  const profileJsonLd = {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: `${SITE_URL}/about`,
    mainEntity: {
      "@type": "Person",
      name: SITE_CONFIG.author.name,
      url: SITE_CONFIG.author.url,
      jobTitle: "Manifest V3 Chrome Extension & Next.js Full-Stack Engineer",
      sameAs: [
        SITE_CONFIG.author.url,
        SITE_CONFIG.author.github,
        SITE_CONFIG.author.linkedin,
        "https://x.com/belikeabhayx",
      ],
    },
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#f6f6f3] text-slate-900">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(profileJsonLd) }}
      />
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 pb-12">
        {/* ── Hero Profile Card ─────────────────────────────────────────── */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-7 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="w-14 h-14 rounded-2xl bg-slate-900 text-white font-bold text-lg flex items-center justify-center shrink-0 shadow-xs">
                AC
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                  Abhay Chauhan
                </h1>
                <p className="text-sm font-medium text-slate-600 mt-0.5">
                  Manifest V3 Chrome Extension &amp; Next.js Full-Stack Engineer
                </p>
                <p className="text-xs text-slate-400 mt-1">Delhi, India · Remote Worldwide</p>
              </div>
            </div>

            <a
              href="https://abhxy.com"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-xs transition-colors"
            >
              <span>Visit Portfolio (abhxy.com)</span>
              <span aria-hidden="true">↗</span>
            </a>
          </div>

          <p className="text-sm text-slate-700 leading-relaxed mt-5 max-w-[68ch]">
            Independent full-stack JavaScript &amp; TypeScript engineer building local-first
            Manifest V3 Chrome extensions and high-performance Next.js web applications for global
            remote teams. I built <strong>Rate Limiter Lab</strong> as an open-source,
            beginner-friendly visual playground to make backend infrastructure concepts like Token
            Bucket, lazy refill, and atomic Redis Lua scripts easy to see and understand.
          </p>

          {/* Core Stack */}
          <div className="mt-5 pt-5 border-t border-slate-100 flex flex-wrap gap-1.5">
            {SKILLS.map((skill) => (
              <span
                key={skill}
                className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-xs font-medium"
              >
                {skill}
              </span>
            ))}
          </div>
        </section>

        {/* ── Featured Projects ─────────────────────────────────────────── */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Selected Work</h2>
            <a
              href="https://abhxy.com/work"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors"
            >
              View all on abhxy.com ↗
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {FEATURED_WORK.map((project) => (
              <a
                key={project.title}
                href={project.href}
                target="_blank"
                rel="noopener noreferrer"
                className="group rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs hover:border-slate-300 hover:shadow-sm transition-all flex flex-col justify-between"
              >
                <div>
                  <span className="text-[11px] font-medium text-slate-400">{project.tag}</span>
                  <h3 className="text-sm font-bold text-slate-900 mt-1 group-hover:text-slate-700">
                    {project.title}
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed mt-2">
                    {project.description}
                  </p>
                </div>
                <p className="text-xs font-semibold text-slate-900 mt-4 flex items-center gap-1">
                  <span>{project.linkLabel}</span>
                  <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">
                    ↗
                  </span>
                </p>
              </a>
            ))}
          </div>
        </section>

        {/* ── Links & Contact ───────────────────────────────────────────── */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 mb-3">Connect</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {SOCIAL_LINKS.map((item) => (
              <a
                key={item.label}
                href={item.href}
                target={item.href.startsWith("mailto:") ? undefined : "_blank"}
                rel={item.href.startsWith("mailto:") ? undefined : "noopener noreferrer"}
                className="rounded-xl border border-slate-200/80 bg-slate-50/70 hover:bg-slate-100 hover:border-slate-300 px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors"
              >
                <span className="text-xs font-semibold text-slate-800">{item.label}</span>
                <span className="text-xs font-mono text-slate-500 truncate">{item.value} ↗</span>
              </a>
            ))}
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              Interested in scoped MV3 Chrome extensions or Next.js builds?{" "}
              <a
                href="https://abhxy.com/hire"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-slate-800 underline underline-offset-2 hover:text-slate-600"
              >
                See services &amp; availability
              </a>
              .
            </p>
            <Link
              href="/"
              className="text-xs font-semibold text-slate-700 hover:text-slate-950 transition-colors"
            >
              ← Back to Live Simulator
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
