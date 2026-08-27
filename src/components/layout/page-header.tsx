import { cn } from '@/lib/utils';

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('mb-5 flex items-start justify-between gap-6', className)}>
      <div className="min-w-0">
        {eyebrow ? <p className="text-micro uppercase text-fg-3">{eyebrow}</p> : null}
        <h1 className="text-h1 text-fg">{title}</h1>
        {description ? (
          <p className="mt-1 max-w-[72ch] text-body text-fg-2">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}
