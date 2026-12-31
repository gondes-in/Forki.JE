import type { ShindokaParticipant } from '../types/shindoka';

export const EVENT_FOLDER_EXTRA_KEY = '__event_folder';
export const ALL_EVENT_FOLDERS_ID = '__all__';
export const UNGROUPED_EVENT_FOLDER_ID = '__ungrouped__';

export interface EventFolderSummary {
  name: string;
  count: number;
  selectedCount: number;
  withPhotoCount: number;
  withPdfCount: number;
}

export function normalizeEventFolderName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 80);
}

export function getParticipantEventFolder(
  participant: Pick<ShindokaParticipant, 'eventFolder' | 'extraColumns'>
): string {
  const direct = normalizeEventFolderName(participant.eventFolder);
  if (direct) return direct;
  const fromExtra = normalizeEventFolderName(participant.extraColumns?.[EVENT_FOLDER_EXTRA_KEY]);
  return fromExtra;
}

export function withParticipantEventFolder(
  participant: ShindokaParticipant,
  folderName: string
): ShindokaParticipant {
  const cleanFolder = normalizeEventFolderName(folderName);
  const nextExtra = { ...(participant.extraColumns || {}) };
  if (cleanFolder) {
    nextExtra[EVENT_FOLDER_EXTRA_KEY] = cleanFolder;
  } else {
    delete nextExtra[EVENT_FOLDER_EXTRA_KEY];
  }
  return {
    ...participant,
    eventFolder: cleanFolder || undefined,
    extraColumns: nextExtra,
  };
}

export function mergeEventFolderNames(
  customFolders: string[],
  participants: Array<Pick<ShindokaParticipant, 'eventFolder' | 'extraColumns'>>
): string[] {
  const byLower = new Map<string, string>();
  const add = (raw: string) => {
    const clean = normalizeEventFolderName(raw);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!byLower.has(key)) {
      byLower.set(key, clean);
    }
  };
  for (const name of customFolders) add(name);
  for (const p of participants) add(getParticipantEventFolder(p));
  return Array.from(byLower.values()).sort((a, b) => a.localeCompare(b, 'id'));
}

export function matchesEventFolderFilter(
  participant: Pick<ShindokaParticipant, 'eventFolder' | 'extraColumns'>,
  activeFolder: string
): boolean {
  if (!activeFolder || activeFolder === ALL_EVENT_FOLDERS_ID) return true;
  const folder = getParticipantEventFolder(participant);
  if (activeFolder === UNGROUPED_EVENT_FOLDER_ID) return !folder;
  return folder.toLowerCase() === normalizeEventFolderName(activeFolder).toLowerCase();
}

export function deriveEventFolderSummaries(
  participants: ShindokaParticipant[],
  customFolders: string[]
): {
  folders: EventFolderSummary[];
  ungroupedCount: number;
  ungroupedSelectedCount: number;
} {
  const folderNames = mergeEventFolderNames(customFolders, participants);
  const summaryMap = new Map<string, EventFolderSummary>();

  for (const name of folderNames) {
    summaryMap.set(name.toLowerCase(), {
      name,
      count: 0,
      selectedCount: 0,
      withPhotoCount: 0,
      withPdfCount: 0,
    });
  }

  let ungroupedCount = 0;
  let ungroupedSelectedCount = 0;

  for (const p of participants) {
    const folder = getParticipantEventFolder(p);
    if (!folder) {
      ungroupedCount += 1;
      if (p.selected) ungroupedSelectedCount += 1;
      continue;
    }
    const key = folder.toLowerCase();
    let entry = summaryMap.get(key);
    if (!entry) {
      entry = {
        name: folder,
        count: 0,
        selectedCount: 0,
        withPhotoCount: 0,
        withPdfCount: 0,
      };
      summaryMap.set(key, entry);
    }
    entry.count += 1;
    if (p.selected) entry.selectedCount += 1;
    if (p.fotoDriveUrl) entry.withPhotoCount += 1;
    if (p.pdfDriveUrl) entry.withPdfCount += 1;
  }

  const folders = Array.from(summaryMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'id')
  );
  return { folders, ungroupedCount, ungroupedSelectedCount };
}

export function renameEventFolderInParticipants(
  participants: ShindokaParticipant[],
  oldName: string,
  newName: string
): {
  nextParticipants: ShindokaParticipant[];
  changedParticipants: ShindokaParticipant[];
} {
  const cleanOld = normalizeEventFolderName(oldName).toLowerCase();
  const cleanNew = normalizeEventFolderName(newName);
  const changedParticipants: ShindokaParticipant[] = [];

  const nextParticipants = participants.map((p) => {
    const current = getParticipantEventFolder(p);
    if (current.toLowerCase() !== cleanOld) return p;
    const updated = withParticipantEventFolder(p, cleanNew);
    changedParticipants.push(updated);
    return updated;
  });

  return { nextParticipants, changedParticipants };
}
