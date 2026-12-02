'use client';

export function ConversationListSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div aria-hidden="true" className="space-y-1 px-2 py-2">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="flex items-center gap-3 px-2 py-2">
          <div className="tg-skeleton h-[52px] w-[52px] shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2 border-b border-[var(--tg-border)] pb-2.5">
            <div className="flex items-center justify-between gap-4">
              <div className="tg-skeleton h-3.5 w-32 rounded-md" />
              <div className="tg-skeleton h-3 w-10 rounded-md" />
            </div>
            <div className="tg-skeleton h-3 w-48 max-w-full rounded-md" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function MessageThreadSkeleton() {
  return (
    <div aria-hidden="true" className="mx-auto flex max-w-3xl flex-col gap-3 py-4">
      <div className="tg-skeleton h-12 w-56 self-start rounded-2xl" />
      <div className="tg-skeleton h-10 w-44 self-start rounded-2xl" />
      <div className="tg-skeleton h-14 w-64 self-end rounded-2xl" />
      <div className="tg-skeleton h-10 w-52 self-start rounded-2xl" />
      <div className="tg-skeleton h-12 w-48 self-end rounded-2xl" />
    </div>
  );
}
