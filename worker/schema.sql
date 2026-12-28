-- 排行榜成绩表：只存原始提交，查询时按“每人最好成绩”聚合
CREATE TABLE IF NOT EXISTS scores (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id    TEXT    NOT NULL,
  player_id  TEXT    NOT NULL,
  name       TEXT    NOT NULL,
  score      INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_scores_game_score ON scores (game_id, score);
CREATE INDEX IF NOT EXISTS idx_scores_game_player ON scores (game_id, player_id);

-- 访问统计明细表：每次路由切换一条（PV），session 去重近似 UV
CREATE TABLE IF NOT EXISTS visits (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  ts       INTEGER NOT NULL,
  path     TEXT    NOT NULL,
  ref      TEXT    NOT NULL DEFAULT 'other',
  referrer TEXT    NOT NULL DEFAULT '',
  session  TEXT    NOT NULL,
  device   TEXT    NOT NULL DEFAULT 'desktop',
  browser  TEXT    NOT NULL DEFAULT '',
  dwell    INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_visits_ts ON visits (ts);
CREATE INDEX IF NOT EXISTS idx_visits_path ON visits (path);
CREATE INDEX IF NOT EXISTS idx_visits_session ON visits (session);

-- 网址收藏聚合站：公开可读，增删改由 /api/links/login 签发的 HMAC token 保护
CREATE TABLE IF NOT EXISTS links (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  category   TEXT    NOT NULL,
  title      TEXT    NOT NULL,
  url        TEXT    NOT NULL,
  note       TEXT    NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_links_category ON links (category, updated_at DESC);

-- 网址收藏自定义分类：仅存管理员新建的分类，内置 ai / netease 由代码提供
CREATE TABLE IF NOT EXISTS link_categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
