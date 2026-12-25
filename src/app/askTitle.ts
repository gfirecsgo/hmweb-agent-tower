import type { TaskAsk } from '../../shared/building.ts';

/** i18n key of what is being asked, the same on the card and over the employee's head. */
export function askTitle({ kind, file }: TaskAsk) {
  if (kind === 'question') return 'chat.ask.question';
  if (!file) return 'chat.ask.approval';
  return /test/i.test(file.rootName) ? 'chat.ask.approval.testFile' : 'chat.ask.approval.file';
}
