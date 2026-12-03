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
