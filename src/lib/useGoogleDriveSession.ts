import { useEffect, useState } from 'react';
import {
  getCachedDriveSession,
  subscribeGoogleDriveSession,
  type DriveSessionInfo,
} from './googleDriveService';

export function useGoogleDriveSession(): DriveSessionInfo | null {
  const [session, setSession] = useState<DriveSessionInfo | null>(() => getCachedDriveSession());

  useEffect(() => {
    setSession(getCachedDriveSession());
    return subscribeGoogleDriveSession((next) => {
      setSession(next);
    });
  }, []);

  return session;
}
