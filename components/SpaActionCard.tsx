import Link from "next/link";
import { ChevronRight } from "lucide-react";

export type SpaIllustrationKind = "spa" | "repair" | "installation" | "filter" | "water" | "documents" | "assistant" | "community";

/** Decorative equipment drawings; no sensor or health state is implied. */
export function SpaIllustration({ kind }: { kind: SpaIllustrationKind }) {
  return <svg viewBox="0 0 160 140" fill="none" aria-hidden="true" focusable="false" className="spa-action-art">
    <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {kind === "spa" || kind === "repair" || kind === "installation" ? <>
        <path d="m17 53 48-20 76 24-46 26-78-22Z" fill="var(--spa-art-fill)" />
        <path d="m17 61 5 42 73 22 43-25 3-43M95 83v42M31 72l4 30m9-27 4 32m10-28 3 32m11-29 3 33m10-28 2 32m19-36-1 29m10-35-1 30m10-36-1 30" opacity=".5" />
        <path d="m33 53 33-13 57 18-30 17-60-18Z" stroke="var(--spa-art-accent)" fill="var(--spa-art-water)" />
        <path d="m46 54 22-8 39 12-18 10-43-14Zm-1-5 8 6m54 0-9 6" opacity=".55" />
        {kind === "spa" ? <path d="M64 25c-9-8 8-10 0-19m17 24c-9-8 8-10 0-19m17 24c-9-8 8-10 0-19" stroke="var(--spa-art-accent)" /> : null}
        {kind === "repair" ? <g transform="translate(100 2) rotate(22 18 32)"><path d="M12 6a15 15 0 0 0-1 26v30a6 6 0 0 0 12 0V32A15 15 0 0 0 22 6v13l-5 4-5-4Z" fill="var(--spa-art-fill)" stroke="var(--spa-art-accent)" /><circle cx="17" cy="61" r="2" /></g> : null}
        {kind === "installation" ? <g stroke="var(--spa-art-accent)"><path d="M116 15h13l17 90-35 11M131 40l-20 8" /><circle cx="140" cy="112" r="9" fill="var(--spa-art-fill)" /><path d="m30 17 15-7m-15 7 12 6m-12-6 6-12" /></g> : null}
      </> : null}
      {kind === "filter" ? <>
        <path d="M41 28v75c0 17 78 17 78 0V28" fill="var(--spa-art-fill)" />
        <ellipse cx="80" cy="27" rx="39" ry="15" /><ellipse cx="80" cy="27" rx="17" ry="6" fill="var(--spa-art-water)" stroke="var(--spa-art-accent)" />
        {[48,56,64,72,80,88,96,104,112].map(x => <path key={x} d={`M${x} ${x < 56 || x > 104 ? 38 : 42}v63`} opacity=".65" />)}
        <path d="M41 99c2 20 76 20 78 0M41 106c2 20 76 20 78 0" stroke="var(--spa-art-accent)" />
      </> : null}
      {kind === "water" ? <>
        <path d="M54 27h45m-37 0v29l-29 48c-6 10 0 17 12 17h66c12 0 18-7 12-17L91 56V27" fill="var(--spa-art-fill)" />
        <path d="M47 91c20 12 39-11 65 0l9 16c3 5 0 9-9 9H45c-9 0-12-4-9-9Z" fill="var(--spa-art-water)" stroke="var(--spa-art-accent)" />
        <path d="M77 43h8m-8 13h8m-6 12h6" /><circle cx="67" cy="101" r="3" /><circle cx="93" cy="95" r="2" />
        <path d="M125 19c0 0-10 14-10 21a10 10 0 0 0 20 0c0-7-10-21-10-21Z" stroke="var(--spa-art-accent)" fill="var(--spa-art-water)" />
      </> : null}
      {kind === "documents" ? <>
        <path d="m35 22 70-7 22 22v78l-82 11Z" fill="var(--spa-art-fill)" /><path d="M105 15v25l22-3M50 48l38-4m-38 19 58-6M50 78l58-6m-58 21 39-4M36 34l-12 5 10 86 68-4" />
        <path d="m72 99 8 6 17-17" stroke="var(--spa-art-accent)" strokeWidth="3" />
      </> : null}
      {kind === "assistant" || kind === "community" ? <>
        <path d="M31 30h95v63H71l-25 21V93H31Z" fill="var(--spa-art-fill)" />
        {kind === "assistant" ? <><path d="M49 64h9l7-17 12 35 13-30 9 12h11" stroke="var(--spa-art-accent)" strokeWidth="2.5" /><path d="M110 17v-9m-5 5h10" /></> : <><circle cx="67" cy="55" r="9" /><path d="M49 79c1-18 35-18 36 0" /><circle cx="100" cy="56" r="7" stroke="var(--spa-art-accent)" /><path d="M91 72c11-6 22 0 22 7" stroke="var(--spa-art-accent)" /></>}
      </> : null}
    </g>
  </svg>;
}

type CardProps = {
  title: string; description: string; illustration: SpaIllustrationKind;
  detail?: string; status?: string; selected?: boolean; external?: boolean;
} & ({ href: string; onClick?: () => void } | { onClick: () => void; href?: never });

export function SpaActionCard({ title, description, illustration, detail, status, selected, external, ...action }: CardProps) {
  const content = <><span className="spa-action-visual"><SpaIllustration kind={illustration} /></span>
    <span className="spa-action-copy">{detail || status ? <span className="spa-action-meta">{detail ? <span className="spa-action-detail">{detail}</span> : null}{status ? <span className="spa-action-status">{status}</span> : null}</span> : null}
      <span className="spa-action-title">{title}</span><span className="spa-action-description">{description}</span>
    </span><ChevronRight className="spa-action-chevron" size={22} aria-hidden="true" /></>;
  return action.href !== undefined ? external
    ? <a href={action.href} target="_blank" rel="noreferrer" onClick={action.onClick} className="spa-action-card focus-ring">{content}</a>
    : <Link href={action.href} onClick={action.onClick} className="spa-action-card focus-ring">{content}</Link>
    : <button type="button" onClick={action.onClick} aria-pressed={selected} className="spa-action-card focus-ring">{content}</button>;
}
