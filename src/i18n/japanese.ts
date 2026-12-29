import { japanese } from './ja';
import { createTranslator } from './translate';

// Only application-generated messages pass through this boundary. In particular,
// a project titled "Done" must stay "Done", even inside a translated sentence.
function japaneseMessage(text: string) {
  // The domain and repository also serve non-UI callers. Keep their error
  // contracts and localize them at display time, including already-open errors.
  const cycle = /^Circular dependency: (.+)\.$/s.exec(text);
  if (cycle) return `依存関係が循環しています。${cycle[1]}`;
  const predecessor = /^Predecessor requires a start on or after (.+)$/.exec(text);
  if (predecessor) return `先行タスクにより、開始日は${predecessor[1]}以降に限られます`;
  const late = /^(\d+) calendar days? past the deadline$/.exec(text);
  if (late) return `期限を${late[1]}日超過`;
  if (text.startsWith('After ')) return '先行タスク ' + text.slice(6);
  if (text.startsWith('Finish this Epic before archiving it: ')) {
    const tasks = /(\d+) tasks? (?:is|are) not Done/.exec(text);
    const stories = /(\d+) Stor(?:y is|ies are) not Completed/.exec(text);
    const items = [tasks && `タスク${tasks[1]}件`, stories && `ストーリー${stories[1]}件`].filter(
      Boolean,
    );
    if (items.length)
      return `未完了の${items.join('と')}があります。エピックをアーカイブする前に、完了またはアーカイブしてください。`;
  }
  const limit = /^A baseline can include up to (\d+) tasks\./.exec(text);
  if (limit) return `基準計画に含められるタスクは${limit[1]}件までです。保存されませんでした。`;
  const size = /^Could not apply (\d+) changes in one transaction\./.exec(text);
  if (size)
    return `${size[1]}件の変更を一括で適用できませんでした。権限とサービスの制限を確認し、再試行するか範囲を絞ってください。スケジュールは変更されていません。`;
  const updated = /Schedule updated for (\d+) task\(s\)\./.exec(text);
  const warnings = /Review (\d+) scheduling warning\(s\)\./.exec(text);
  if (updated || warnings)
    return (
      (updated ? `タスク${updated[1]}件のスケジュールを更新しました。` : '') +
      (warnings ? `スケジュールの警告${warnings[1]}件を確認してください。` : '')
    );
  if (text.startsWith('Local test identity preparation failed'))
    return 'テスト用アカウントを準備できませんでした。認証エミュレーターを再起動してお試しください。';
  const auth = /\((auth\/[\w-]+)\)/.exec(text);
  switch (auth?.[1]) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'ログインがキャンセルされました。';
    case 'auth/popup-blocked':
      return 'ポップアップがブロックされました。このサイトのポップアップを許可してから、もう一度お試しください。';
    case 'auth/network-request-failed':
      return 'ネットワークに接続できません。接続を確認して再試行してください。';
    default:
      return auth ? `ログインできませんでした。もう一度お試しください（${auth[1]}）。` : text;
  }
}

export const ja = createTranslator('ja', japanese, japaneseMessage);
