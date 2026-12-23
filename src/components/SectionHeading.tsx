export default function SectionHeading({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-12 md:mb-16 max-w-2xl">
      <p className="flex items-center gap-3 text-xs font-bold uppercase tracking-[0.25em] text-accent-bright mb-4">
        <span className="h-px w-8 bg-accent" aria-hidden="true" />
        {eyebrow}
      </p>
      <h2 className="text-4xl md:text-5xl font-bold tracking-tight text-foreground">{title}</h2>
      {children && <p className="mt-5 text-lg leading-relaxed text-muted">{children}</p>}
    </div>
  );
}
