'use client';

import Image from 'next/image';
import { useState } from 'react';

export default function ClientAvatar({ url, initials }: { url?: string | null; initials: string }) {
  const [failed, setFailed] = useState(false);
  let src: string | undefined;
  if (url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') src = parsed.href;
    } catch {
      // An invalid or missing profile photo uses the initials.
    }
  }

  return (
    <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-indigo-50 text-sm font-semibold text-indigo-800 ring-1 ring-inset ring-indigo-100">
      {src && !failed ? (
        <Image src={src} alt="" width={40} height={40} unoptimized
          className="size-full object-cover" onError={() => setFailed(true)} />
      ) : initials}
    </div>
  );
}
