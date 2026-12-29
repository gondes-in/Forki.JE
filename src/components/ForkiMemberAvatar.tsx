import React, { useEffect, useRef, useState } from 'react';
import { UserRound } from 'lucide-react';
import type { ForkiMember } from '../types';
import { loadForkiMemberPhoto } from '../lib/forkiMemberService';
import { normalizeForkiPhotoUrl } from '../lib/forkiMemberUtils';

// Bounded in-memory photo cache & concurrency queue so scrolling through hundreds of athletes stays fast
const photoCache = new Map<string, string | null>();
const inflightRequests = new Map<string, Promise<string | null>>();
const MAX_CONCURRENT = 4;
let activeCount = 0;
const pendingQueue: Array<() => void> = [];

function enqueuePhotoLoad(memberKey: string): Promise<string | null> {
  if (photoCache.has(memberKey)) {
    return Promise.resolve(photoCache.get(memberKey) ?? null);
  }
  const existing = inflightRequests.get(memberKey);
  if (existing) return existing;

  const promise = new Promise<string | null>((resolve) => {
    const run = () => {
      activeCount += 1;
      void loadForkiMemberPhoto(memberKey)
        .then((dataUrl) => {
          photoCache.set(memberKey, dataUrl);
          resolve(dataUrl);
        })
        .catch(() => {
          resolve(null);
        })
        .finally(() => {
          activeCount = Math.max(0, activeCount - 1);
          inflightRequests.delete(memberKey);
          const next = pendingQueue.shift();
          if (next) next();
        });
    };

    if (activeCount < MAX_CONCURRENT) {
      run();
    } else {
      pendingQueue.push(run);
    }
  });

  inflightRequests.set(memberKey, promise);
  return promise;
}

export function setForkiMemberPhotoCache(memberKey: string, photoDataUrl?: string | null): void {
  if (!memberKey) return;
  if (photoDataUrl === undefined) {
    photoCache.delete(memberKey);
  } else {
    photoCache.set(memberKey, photoDataUrl);
  }
}

export function clearForkiMemberPhotoCache(): void {
  photoCache.clear();
  inflightRequests.clear();
}

interface ForkiMemberAvatarProps {
  member: ForkiMember;
  size?: 'sm' | 'md';
  onClick?: () => void;
}

export const ForkiMemberAvatar: React.FC<ForkiMemberAvatarProps> = ({
  member,
  size = 'sm',
  onClick,
}) => {
  const safePhotoUrl = member.photoUrl ? normalizeForkiPhotoUrl(member.photoUrl) : '';
  const initialDirect = member.photoDataUrl || safePhotoUrl || null;

  const [loadedDataUrl, setLoadedDataUrl] = useState<string | null>(() => {
    if (member.photoDataUrl) return member.photoDataUrl;
    if (photoCache.has(member.memberKey)) return photoCache.get(member.memberKey) ?? null;
    return null;
  });
  const [imgFailed, setImgFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const effectiveSrc = loadedDataUrl || initialDirect;

  useEffect(() => {
    setImgFailed(false);
    if (member.photoDataUrl) {
      setLoadedDataUrl(member.photoDataUrl);
      return;
    }
    if (photoCache.has(member.memberKey)) {
      setLoadedDataUrl(photoCache.get(member.memberKey) ?? null);
      return;
    }
    setLoadedDataUrl(null);
  }, [member.memberKey, member.photoDataUrl, member.photoUrl, member.hasPhoto]);

  useEffect(() => {
    if (effectiveSrc || !member.hasPhoto) return;
    if (photoCache.has(member.memberKey)) {
      setLoadedDataUrl(photoCache.get(member.memberKey) ?? null);
      return;
    }

    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      let active = true;
      void enqueuePhotoLoad(member.memberKey).then((url) => {
        if (active && url) setLoadedDataUrl(url);
      });
      return () => {
        active = false;
      };
    }

    let cancelled = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void enqueuePhotoLoad(member.memberKey).then((url) => {
            if (!cancelled && url) {
              setLoadedDataUrl(url);
            }
          });
        }
      },
      { rootMargin: '220px' }
    );
    observer.observe(el);

    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [effectiveSrc, member.hasPhoto, member.memberKey]);

  const sizeClass =
    size === 'md'
      ? 'h-[68px] w-[54px] rounded-xl border-2'
      : 'h-14 w-11 rounded-lg border';

  const content =
    effectiveSrc && !imgFailed ? (
      <img
        src={effectiveSrc}
        alt={`Foto ${member.name}`}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => {
          setImgFailed(true);
          if (member.hasPhoto && !loadedDataUrl) {
            void enqueuePhotoLoad(member.memberKey).then((url) => {
              if (url) {
                setImgFailed(false);
                setLoadedDataUrl(url);
              }
            });
          }
        }}
        className="h-full w-full object-cover object-[50%_22%]"
      />
    ) : (
      <div className="flex h-full w-full flex-col items-center justify-center bg-slate-100 text-slate-400">
        <UserRound className={size === 'md' ? 'h-6 w-6' : 'h-5 w-5'} aria-hidden="true" />
      </div>
    );

  if (onClick) {
    return (
      <div ref={containerRef} className="shrink-0">
        <button
          type="button"
          onClick={onClick}
          title={`Lihat kartu & foto ${member.name}`}
          aria-label={`Lihat kartu dan foto ${member.name}`}
          className={`${sizeClass} block overflow-hidden border-[#7D0606]/35 bg-slate-100 shadow-2xs transition-transform hover:scale-105 hover:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/30`}
        >
          {content}
        </button>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`${sizeClass} shrink-0 overflow-hidden border-[#7D0606]/30 bg-slate-100`}
    >
      {content}
    </div>
  );
};
