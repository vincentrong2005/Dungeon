import { compare, validate } from 'compare-versions';

/**
 * 世界书版本检测（以角色卡的版本号 `character_version` 为准）
 *
 * 世界书随角色卡一起发布，读取当前角色卡的版本号与 {@link LATEST_WORLDBOOK_VERSION} 比较：
 * - 低于最新版本，或角色卡没有填写版本号 → 视为需要更新；
 * - 当前没有打开角色卡 / 读取失败 → 无法判断，不打扰玩家。
 *
 * 发布新版本时：同时修改角色卡的版本号和这里的常量即可，
 * 一次性提醒按版本号记录，新版本会重新提醒一次。
 */
export const LATEST_WORLDBOOK_VERSION = '2.1.0';
const NOTIFIED_STORAGE_KEY_PREFIX = 'dungeon_worldbook_update_notified_';

export type WorldbookVersionStatus = 'unchecked' | 'latest' | 'outdated' | 'unknown';

export interface WorldbookVersionState {
  status: WorldbookVersionStatus;
  /** 检测到的角色卡版本；角色卡未填写版本号时为 null */
  currentVersion: string | null;
  latestVersion: string;
}

export const worldbookVersionState = reactive<WorldbookVersionState>({
  status: 'unchecked',
  currentVersion: null,
  latestVersion: LATEST_WORLDBOOK_VERSION,
});

function extractVersion(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const matched = raw.match(/\d+(?:\.\d+){0,2}/u)?.[0];
  return matched && validate(matched) ? matched : null;
}

async function readCharacterVersion(): Promise<{ found: boolean; version: string | null }> {
  const charData = getCharData('current');
  const fromCharData = extractVersion(charData?.data?.character_version);
  if (fromCharData) return { found: true, version: fromCharData };

  // 酒馆可能只懒加载了浅层角色数据，再读一次完整角色卡
  try {
    const character = await getCharacter('current');
    return { found: true, version: extractVersion(character.version) };
  } catch {
    return { found: Boolean(charData), version: null };
  }
}

async function detectWorldbookVersion(): Promise<Pick<WorldbookVersionState, 'status' | 'currentVersion'>> {
  const { found, version } = await readCharacterVersion();
  if (!found) return { status: 'unknown', currentVersion: null };
  if (!version) return { status: 'outdated', currentVersion: null };
  return {
    status: compare(version, LATEST_WORLDBOOK_VERSION, '<') ? 'outdated' : 'latest',
    currentVersion: version,
  };
}

let pendingCheck: Promise<WorldbookVersionState> | null = null;

export function checkWorldbookVersion(): Promise<WorldbookVersionState> {
  pendingCheck ??= detectWorldbookVersion()
    .then(result => {
      Object.assign(worldbookVersionState, result);
      return worldbookVersionState;
    })
    .catch(err => {
      console.warn('[WorldbookVersion] 版本检测失败:', err);
      worldbookVersionState.status = 'unknown';
      return worldbookVersionState;
    })
    .finally(() => {
      pendingCheck = null;
    });
  return pendingCheck;
}

const notifiedStorageKey = () => `${NOTIFIED_STORAGE_KEY_PREFIX}${LATEST_WORLDBOOK_VERSION}`;

export function hasNotifiedWorldbookUpdate(): boolean {
  try {
    return localStorage.getItem(notifiedStorageKey()) === '1';
  } catch {
    return false;
  }
}

export function markWorldbookUpdateNotified(): void {
  try {
    localStorage.setItem(notifiedStorageKey(), '1');
  } catch {
    // 存储不可用时本次会话内不再弹出即可
  }
}

export function describeCurrentWorldbookVersion(state: WorldbookVersionState = worldbookVersionState): string {
  return state.currentVersion ?? `低于 ${LATEST_WORLDBOOK_VERSION} 的旧版本`;
}
