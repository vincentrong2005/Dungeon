<template>
  <div class="w-full relative">
    <!-- Splash Screen（场景切换由墨迹转场覆盖，无需额外淡入淡出） -->
    <SplashScreen
      v-if="appState === 'SPLASH'"
      key="splash"
      :environment-report="environmentReport"
      :environment-checking="isEnvironmentChecking"
      :suppress-environment-panel="isStartingGame"
      @start="startGame"
      @force-start="forceStartGame"
      @check-environment="checkEnvironment()"
      @toggle-fullscreen="toggleFullScreen"
      @open-collection="isCollectionOpen = true"
      @open-tutorial="startTutorialTraining"
      @background-change="splashBackgroundUrl = $event"
    />

    <!-- Game -->
    <GameView
      v-else
      key="game"
      :show-opening-entry="isOpeningEntryOpen"
      :opening-entry-background-url="splashBackgroundUrl"
      :opening-entry-loading="isOpeningEntrySubmitting"
      :opening-entry-error="openingEntryError"
      @back-to-splash="handleBackToSplash"
      @submit-opening-entry="handleOpeningEntrySubmit"
    />
    <WitchCollectionModal :is-open="isCollectionOpen" @close="isCollectionOpen = false" />
    <TutorialBattleView v-if="isTutorialBattleOpen" @close="closeTutorialBattle" />
    <DungeonModal
      title="世界书有新版本"
      :icon="BookUp"
      :is-open="isWorldbookUpdateNoticeOpen"
      @close="closeWorldbookUpdateNotice"
    >
      <div class="worldbook-update-notice">
        <p>
          检测到你当前使用的世界书版本为
          <strong>{{ describeCurrentWorldbookVersion() }}</strong>，最新版本为
          <strong>{{ worldbookVersionState.latestVersion }}</strong>。
        </p>
        <p>旧版世界书可能缺少新区域、新角色与新事件的设定，建议更新后再游玩。</p>
        <p class="worldbook-update-notice__how">
          更新方法：前往 Discord 帖子内重新下载角色卡并选择酒馆界面的 替换/更新，直接覆盖内嵌的世界书即可。
        </p>
        <p class="worldbook-update-notice__hint">本提示只出现一次，之后可在「设置」中查看。</p>
        <div class="worldbook-update-notice__actions">
          <button type="button" class="worldbook-update-notice__btn" @click="closeWorldbookUpdateNotice">我知道了</button>
        </div>
      </div>
    </DungeonModal>
    <SceneTransitionOverlay />
  </div>
</template>

<script setup lang="ts">
import { BookUp } from 'lucide-vue-next';
import { ensureAuthorTestAccessBenefits } from './authorTestAccess';
import DungeonModal from './components/DungeonModal.vue';
import GameView from './components/GameView.vue';
import SceneTransitionOverlay from './components/SceneTransitionOverlay.vue';
import SplashScreen from './components/SplashScreen.vue';
import TutorialBattleView from './components/TutorialBattleView.vue';
import WitchCollectionModal from './components/WitchCollectionModal.vue';
import { disposeBgm, initializeBgm } from './bgm';
import { disposeSfx, initializeSfx } from './sfx';
import { runEnvironmentCheck, type EnvironmentCheckReport } from './environmentCheck';
import { toggleFullScreen } from './fullscreen';
import { useGameStore } from './gameStore';
import { buildOpeningPrompt, type OpeningInfoSubmission } from './openingProfile';
import { runSceneTransition } from './sceneTransition';
import {
  checkWorldbookVersion,
  describeCurrentWorldbookVersion,
  hasNotifiedWorldbookUpdate,
  markWorldbookUpdateNotified,
  worldbookVersionState,
} from './worldbookVersion';

const appState = ref<'SPLASH' | 'GAME'>('SPLASH');
const isCollectionOpen = ref(false);
const isTutorialBattleOpen = ref(false);
const isOpeningEntryOpen = ref(false);
const isOpeningEntrySubmitting = ref(false);
const isEnvironmentChecking = ref(false);
const isStartingGame = ref(false);
const openingEntryError = ref<string | null>(null);
const splashBackgroundUrl = ref('');
const environmentReport = ref<EnvironmentCheckReport | null>(null);
const isWorldbookUpdateNoticeOpen = ref(false);
const gameStore = useGameStore();

function startTutorialTraining() {
  void runSceneTransition(() => {
    isTutorialBattleOpen.value = true;
  });
}

function closeTutorialBattle() {
  void runSceneTransition(() => {
    isTutorialBattleOpen.value = false;
  });
}

onMounted(() => {
  ensureAuthorTestAccessBenefits();
  void initializeBgm();
  initializeSfx();
  void notifyWorldbookUpdateOnce();
});

async function notifyWorldbookUpdateOnce() {
  const state = await checkWorldbookVersion();
  if (state.status !== 'outdated' || hasNotifiedWorldbookUpdate()) return;
  isWorldbookUpdateNoticeOpen.value = true;
}

function closeWorldbookUpdateNotice() {
  isWorldbookUpdateNoticeOpen.value = false;
  markWorldbookUpdateNotified();
}

onUnmounted(() => {
  disposeBgm();
  disposeSfx();
});

/**
 * 开始游戏：初始化 gameStore（加载最新楼层状态、MVU）
 */
async function startGame() {
  if (isEnvironmentChecking.value) return;

  isStartingGame.value = true;
  try {
    const report = await checkEnvironment({ notifyFailure: true });
    if (!report.ready) return;

    environmentReport.value = null;
    await enterGame();
  } finally {
    isStartingGame.value = false;
  }
}

async function forceStartGame() {
  if (isEnvironmentChecking.value) return;

  toastr.warning('已跳过环境检测，若依赖缺失可能导致游戏异常。', '无视风险开始');
  await enterGame();
}

async function enterGame() {
  // 墨迹覆盖后再切换并加载楼层状态；加载期间停在全黑帧
  await runSceneTransition(async () => {
    appState.value = 'GAME';
    isOpeningEntryOpen.value = false;
    isOpeningEntrySubmitting.value = false;
    openingEntryError.value = null;
    await nextTick();
    await gameStore.initialize();
    isOpeningEntryOpen.value = gameStore.isFreshChatSession();
  });
}

function handleBackToSplash() {
  void runSceneTransition(() => {
    isOpeningEntryOpen.value = false;
    isOpeningEntrySubmitting.value = false;
    openingEntryError.value = null;
    appState.value = 'SPLASH';
  });
}

async function checkEnvironment(options: { notifyFailure?: boolean } = {}) {
  if (isEnvironmentChecking.value && environmentReport.value) {
    return environmentReport.value;
  }

  isEnvironmentChecking.value = true;
  try {
    const report = await runEnvironmentCheck();
    environmentReport.value = report;
    if (!report.ready && options.notifyFailure) {
      toastr.error(report.summary, '环境未就绪');
    }
    return report;
  } finally {
    isEnvironmentChecking.value = false;
  }
}

async function handleOpeningEntrySubmit(payload: OpeningInfoSubmission) {
  if (isOpeningEntrySubmitting.value) return;

  isOpeningEntrySubmitting.value = true;
  openingEntryError.value = null;

  try {
    const roleProfile = {
      种族: payload.race,
      姓名: payload.name,
      年龄: payload.age,
      贞操: payload.chastity,
      天赋: payload.talent,
      外貌: payload.appearance,
      特征: payload.traits,
      身高: payload.heightCm,
      体重: payload.weightType,
      胸围: payload.bust,
      臀部: payload.hips,
      小穴: payload.vagina,
      屁穴: payload.anus,
      敏感点: payload.sensitivePoints,
      背景故事: payload.backstory,
    };

    const openingProfileFields = {
      主角信息: roleProfile,
    };

    await gameStore.updateStatDataFields(openingProfileFields);
    gameStore.setPendingStatDataChanges(openingProfileFields);

    await gameStore.sendAction(buildOpeningPrompt(payload));
    if (gameStore.error) {
      openingEntryError.value = gameStore.error;
      return;
    }

    isOpeningEntryOpen.value = false;
  } catch (err) {
    openingEntryError.value = err instanceof Error ? err.message : String(err);
  } finally {
    isOpeningEntrySubmitting.value = false;
  }
}
</script>

<style scoped>
.worldbook-update-notice {
  display: flex;
  flex-direction: column;
  gap: 12px;
  color: var(--dg-text, #e8dcc4);
  font-family: var(--dg-font-ui, inherit);
  font-size: 14px;
  line-height: 1.75;
}

.worldbook-update-notice strong {
  color: #f0d08a;
}

.worldbook-update-notice__how {
  padding: 10px 12px;
  border: 1px solid rgba(201, 161, 96, 0.35);
  border-radius: 2px;
  background: rgba(0, 0, 0, 0.25);
}

.worldbook-update-notice__hint {
  opacity: 0.6;
  font-size: 12px;
}

.worldbook-update-notice__actions {
  display: flex;
  justify-content: center;
}

.worldbook-update-notice__btn {
  min-width: 132px;
  padding: 8px 20px;
  border: 1px solid rgba(201, 161, 96, 0.6);
  border-radius: 2px;
  background: linear-gradient(180deg, #3a2716, #1c120a);
  color: #f0d08a;
  cursor: pointer;
  transition: border-color 0.2s, filter 0.2s;
}

.worldbook-update-notice__btn:hover,
.worldbook-update-notice__btn:focus-visible {
  border-color: rgba(240, 208, 138, 0.9);
  filter: brightness(1.15);
  outline: none;
}
</style>
