package main

import (
	"context"
	"flag"
	"fmt"
	"math/rand"
	"os"
	"path/filepath"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

type tagDef struct {
	name   string
	color  string
	domain int
	weight float64
}

var seedTags = []tagDef{
	// 0: 前端与图形（强关联星系）
	{name: "前端架构", color: "blue", domain: 0, weight: 3.4},
	{name: "Vue 3", color: "emerald", domain: 0, weight: 2.8},
	{name: "TypeScript", color: "sky", domain: 0, weight: 3.0},
	{name: "Canvas 2D", color: "cyan", domain: 0, weight: 2.5},
	{name: "WebGL / GPU", color: "indigo", domain: 0, weight: 1.8},
	{name: "性能优化", color: "amber", domain: 0, weight: 3.2},
	{name: "动效设计", color: "pink", domain: 0, weight: 1.7},
	{name: "设计系统", color: "violet", domain: 0, weight: 2.4},
	{name: "数据可视化", color: "teal", domain: 0, weight: 2.1},
	{name: "图形算法", color: "purple", domain: 0, weight: 1.5},

	// 1: 后端与系统
	{name: "Go 后端", color: "cyan", domain: 1, weight: 3.0},
	{name: "SQLite", color: "blue", domain: 1, weight: 2.6},
	{name: "分布式缓存", color: "indigo", domain: 1, weight: 1.9},
	{name: "并发控制", color: "orange", domain: 1, weight: 2.0},
	{name: "网络协议", color: "sky", domain: 1, weight: 1.6},
	{name: "API 设计", color: "emerald", domain: 1, weight: 2.2},
	{name: "安全合规", color: "red", domain: 1, weight: 1.3},
	{name: "隐私保护", color: "rose", domain: 1, weight: 1.1},
	{name: "命令行工具", color: "teal", domain: 1, weight: 1.8},
	{name: "桌面应用", color: "purple", domain: 1, weight: 2.1},

	// 2: AI 与工程实践
	{name: "AI / LLM", color: "violet", domain: 2, weight: 3.6},
	{name: "Agent 工作流", color: "purple", domain: 2, weight: 2.9},
	{name: "向量检索", color: "indigo", domain: 2, weight: 2.0},
	{name: "Prompt 工程", color: "pink", domain: 2, weight: 2.2},
	{name: "评估基准", color: "amber", domain: 2, weight: 1.7},
	{name: "论文精读", color: "blue", domain: 2, weight: 2.5},
	{name: "开源项目", color: "emerald", domain: 2, weight: 2.7},
	{name: "测试策略", color: "teal", domain: 2, weight: 1.8},
	{name: "工程化", color: "sky", domain: 2, weight: 2.4},

	// 3: 产品与视觉设计
	{name: "产品设计", color: "orange", domain: 3, weight: 2.6},
	{name: "交互原型", color: "pink", domain: 3, weight: 2.0},
	{name: "用户研究", color: "amber", domain: 3, weight: 1.6},
	{name: "信息架构", color: "cyan", domain: 3, weight: 1.9},
	{name: "视觉语言", color: "violet", domain: 3, weight: 2.2},
	{name: "色彩系统", color: "red", domain: 3, weight: 1.7},
	{name: "字体排版", color: "yellow", domain: 3, weight: 1.4},
	{name: "图标规范", color: "indigo", domain: 3, weight: 1.3},
	{name: "深色主题", color: "purple", domain: 3, weight: 1.5},

	// 4: 创作、阅读与灵感（中型星系）
	{name: "阅读笔记", color: "emerald", domain: 4, weight: 2.9},
	{name: "技术博客", color: "blue", domain: 4, weight: 2.6},
	{name: "灵感收集", color: "yellow", domain: 4, weight: 2.5},
	{name: "摄影参考", color: "amber", domain: 4, weight: 2.1},
	{name: "电影分镜", color: "red", domain: 4, weight: 1.5},
	{name: "建筑空间", color: "teal", domain: 4, weight: 1.6},
	{name: "工业设计", color: "orange", domain: 4, weight: 1.4},
	{name: "音乐歌单", color: "pink", domain: 4, weight: 1.2},

	// 5: 独立单星 / 弱关联生活标签（测试独星系统）
	{name: "旅行规划", color: "sky", domain: 5, weight: 1.4},
	{name: "美食记录", color: "orange", domain: 6, weight: 1.3},
	{name: "效率工具", color: "emerald", domain: 7, weight: 1.8},
	{name: "财务规划", color: "green", domain: 8, weight: 1.1},
	{name: "健身日志", color: "red", domain: 9, weight: 0.9},
	{name: "待办归档", color: "amber", domain: 10, weight: 0.8},
}

// 合法展示色闭集修正（rose -> pink, green -> emerald）
func normalizeColor(c string) string {
	switch c {
	case "rose":
		return string(storage.TagColorPink)
	case "green":
		return string(storage.TagColorEmerald)
	default:
		return c
	}
}

var titlePrefixes = []string{
	"深度解析", "实战笔记", "架构评审", "设计方案", "性能调优",
	"踩坑总结", "参考手册", "实验记录", "会议纪要", "周报摘录",
	"读书批注", "源码走读", "复盘报告", "对比调研", "原型草图",
	"灵感剪报", "工具清单", "最佳实践", "论文笔记", "需求文档",
}

var titleSuffixes = []string{
	"与落地方案", "关键指标对比", "演进路线图", "边界条件梳理", "案例拆解",
	"可复用模板", "常见问题汇总", "阶段性复盘", "设计权衡", "后续优化项",
}

var fileExts = []string{".md", ".pdf", ".png", ".jpg", ".ts", ".go", ".fig", ".mp4", ".csv", ".txt"}

var urlHosts = []string{
	"https://developer.mozilla.org/docs/",
	"https://github.com/pan-Z2l0aHVi/mono/issues/",
	"https://go.dev/doc/",
	"https://vuejs.org/guide/",
	"https://arxiv.org/abs/2601.",
	"https://www.figma.com/file/",
	"https://sqlite.org/docs/",
	"https://web.dev/articles/",
}

func main() {
	dbPath := flag.String("db", "seed-library-100k.db", "目标 SQLite 数据库路径")
	count := flag.Int("count", 100000, "生成资源总数")
	untaggedRatio := flag.Float64("untagged-ratio", 0.08, "无标签资源占比（0~1）")
	seed := flag.Int64("seed", 20270102, "随机种子")
	force := flag.Bool("force", false, "允许覆盖已存在的目标数据库文件")
	flag.Parse()

	absDB, err := filepath.Abs(*dbPath)
	if err != nil {
		fatalf("解析数据库路径失败: %v", err)
	}
	if _, err := os.Stat(absDB); err == nil {
		if !*force {
			fatalf("目标文件已存在: %s（请换一个路径，或传入 -force 覆盖）", absDB)
		}
		for _, suffix := range []string{"", "-wal", "-shm"} {
			_ = os.Remove(absDB + suffix)
		}
	}
	if err := os.MkdirAll(filepath.Dir(absDB), 0o755); err != nil {
		fatalf("创建目录失败: %v", err)
	}

	start := time.Now()
	db, err := storage.Open(absDB)
	if err != nil {
		fatalf("打开/初始化数据库失败: %v", err)
	}
	defer func() { _ = db.Close() }()

	sqlDB := db.SqlDB()
	if _, err := sqlDB.Exec(`PRAGMA synchronous = OFF; PRAGMA journal_mode = MEMORY; PRAGMA temp_store = MEMORY;`); err != nil {
		fatalf("设置批量写入 pragma 失败: %v", err)
	}

	rng := rand.New(rand.NewSource(*seed))
	nowSec := time.Now().Unix()
	threeYearsSec := int64(3 * 365 * 24 * 3600)

	// 构建域索引与累积权重，模拟真实用户高频标签幂律分布
	domainTags := make(map[int][]int)
	cumWeights := make([]float64, len(seedTags))
	totalWeight := 0.0
	for i, td := range seedTags {
		domainTags[td.domain] = append(domainTags[td.domain], i)
		totalWeight += td.weight
		cumWeights[i] = totalWeight
	}

	pickWeightedTag := func() int {
		r := rng.Float64() * totalWeight
		lo, hi := 0, len(cumWeights)-1
		for lo < hi {
			mid := (lo + hi) / 2
			if cumWeights[mid] < r {
				lo = mid + 1
			} else {
				hi = mid
			}
		}
		return lo
	}

	// 将大主题域拆成 2~5 颗恒星的自然星团（模拟真实知识库：若干多星系 + 独立单星，避免全图黏连成单个巨星系）
	clusterSize := 4
	pickSecondaryTag := func(primary int) int {
		dom := seedTags[primary].domain
		sameDomain := domainTags[dom]
		if len(sameDomain) <= 1 {
			return primary
		}
		// 在同域内按局部邻近子团共现，形成 15~20 个结构清晰的多星系与数十条引力边
		posInDom := 0
		for idx, tagIdx := range sameDomain {
			if tagIdx == primary {
				posInDom = idx
				break
			}
		}
		start := (posInDom / clusterSize) * clusterSize
		end := min(start+clusterSize, len(sameDomain))
		sub := sameDomain[start:end]
		if len(sub) <= 1 {
			return primary
		}
		// 优先与子团内核心星或相邻星共现，避免子团内也变成全连通密集网
		cand := sub[rng.Intn(len(sub))]
		if cand == primary {
			cand = sub[(posInDom-start+1)%len(sub)]
		}
		return cand
	}

	ctx := context.Background()
	tx, err := sqlDB.BeginTx(ctx, nil)
	if err != nil {
		fatalf("开启事务失败: %v", err)
	}

	stmtTag, err := tx.PrepareContext(ctx, `INSERT INTO tags (id, name, created_at) VALUES (?, ?, ?)`)
	if err != nil {
		fatalf("准备 tags 语句失败: %v", err)
	}
	stmtColor, err := tx.PrepareContext(ctx, `INSERT OR REPLACE INTO tag_colors (name, color) VALUES (?, ?)`)
	if err != nil {
		fatalf("准备 tag_colors 语句失败: %v", err)
	}
	stmtRes, err := tx.PrepareContext(ctx, `INSERT INTO resources (id, title, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`)
	if err != nil {
		fatalf("准备 resources 语句失败: %v", err)
	}
	stmtSrc, err := tx.PrepareContext(ctx, `INSERT INTO sources (id, resource_id, type, location, available, is_preferred, order_index, metadata_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 0, '', ?, ?)`)
	if err != nil {
		fatalf("准备 sources 语句失败: %v", err)
	}
	stmtTagging, err := tx.PrepareContext(ctx, `INSERT OR IGNORE INTO taggings (resource_id, tag_id, created_at) VALUES (?, ?, ?)`)
	if err != nil {
		fatalf("准备 taggings 语句失败: %v", err)
	}

	tagIDs := make([]string, len(seedTags))
	for i, td := range seedTags {
		id := fmt.Sprintf("seed-tag-%02d", i+1)
		tagIDs[i] = id
		created := nowSec - int64(rng.Int63n(threeYearsSec))
		if _, err := stmtTag.ExecContext(ctx, id, td.name, created); err != nil {
			fatalf("写入标签 %s 失败: %v", td.name, err)
		}
		if _, err := stmtColor.ExecContext(ctx, td.name, normalizeColor(td.color)); err != nil {
			fatalf("写入标签颜色 %s 失败: %v", td.name, err)
		}
	}

	var untaggedCount, singleTagCount, multiTagCount, totalTaggings int
	untaggedCut := *untaggedRatio
	singleCut := untaggedCut + (1.0-untaggedCut)*0.67
	twoTagCut := singleCut + (1.0-untaggedCut)*0.24

	for i := 0; i < *count; i++ {
		resID := fmt.Sprintf("seed-res-%06d", i+1)
		srcID := fmt.Sprintf("seed-src-%06d", i+1)
		created := nowSec - int64(rng.Int63n(threeYearsSec))
		updated := created + int64(rng.Int63n(max(1, nowSec-created)))

		roll := rng.Float64()
		var chosen []int
		switch {
		case roll < untaggedCut:
			untaggedCount++
		case roll < singleCut:
			singleTagCount++
			chosen = []int{pickWeightedTag()}
		case roll < twoTagCut:
			multiTagCount++
			t0 := pickWeightedTag()
			t1 := pickSecondaryTag(t0)
			if t1 != t0 {
				chosen = []int{t0, t1}
			} else {
				chosen = []int{t0}
			}
		default:
			multiTagCount++
			t0 := pickWeightedTag()
			t1 := pickSecondaryTag(t0)
			t2 := pickSecondaryTag(t1)
			chosen = appendUnique(chosen, t0)
			chosen = appendUnique(chosen, t1)
			chosen = appendUnique(chosen, t2)
		}

		var title string
		prefix := titlePrefixes[rng.Intn(len(titlePrefixes))]
		suffix := titleSuffixes[rng.Intn(len(titleSuffixes))]
		if len(chosen) > 0 {
			title = fmt.Sprintf("%s：%s %s #%d", prefix, seedTags[chosen[0]].name, suffix, i+1)
		} else {
			title = fmt.Sprintf("待整理 %s #%d", suffix, i+1)
		}
		note := ""
		if rng.Float64() < 0.35 {
			note = fmt.Sprintf("模拟高强度使用数据，批次 #%d。", (i/1000)+1)
		}

		if _, err := stmtRes.ExecContext(ctx, resID, title, note, created, updated); err != nil {
			fatalf("写入资源 %s 失败: %v", resID, err)
		}

		srcType := string(storage.SourceTypeFile)
		location := fmt.Sprintf("/seed-vault/batch-%02d/item-%06d%s", (i/5000)+1, i+1, fileExts[rng.Intn(len(fileExts))])
		if rng.Float64() < 0.45 {
			srcType = string(storage.SourceTypeURL)
			location = fmt.Sprintf("%s%06d", urlHosts[rng.Intn(len(urlHosts))], i+1)
		}
		available := 1
		if rng.Float64() < 0.03 {
			available = 0
		}
		if _, err := stmtSrc.ExecContext(ctx, srcID, resID, srcType, location, available, created, updated); err != nil {
			fatalf("写入 source %s 失败: %v", srcID, err)
		}

		for _, tIdx := range chosen {
			if _, err := stmtTagging.ExecContext(ctx, resID, tagIDs[tIdx], created); err != nil {
				fatalf("写入 tagging 失败: %v", err)
			}
			totalTaggings++
		}

		if (i+1)%25000 == 0 {
			fmt.Printf("进度: %d / %d (%.1fs)\n", i+1, *count, time.Since(start).Seconds())
		}
	}

	_ = stmtTag.Close()
	_ = stmtColor.Close()
	_ = stmtRes.Close()
	_ = stmtSrc.Close()
	_ = stmtTagging.Close()

	if err := tx.Commit(); err != nil {
		fatalf("提交事务失败: %v", err)
	}

	// 恢复正常 WAL 并更新统计信息，确保查询计划贴近真实生产环境
	if _, err := sqlDB.Exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; ANALYZE;`); err != nil {
		fatalf("恢复 WAL 与 ANALYZE 失败: %v", err)
	}

	fi, _ := os.Stat(absDB)
	sizeMB := float64(fi.Size()) / (1024 * 1024)
	fmt.Printf(
		"\n完成！耗时 %.2fs | 文件: %s (%.1f MB)\n"+
			"  标签数: %d\n"+
			"  资源总数: %d\n"+
			"    - 无标签（彗星 / 未分类）: %d\n"+
			"    - 单标签（专属行星）: %d\n"+
			"    - 多标签共现（共享行星 / 引力连线）: %d\n"+
			"  总 tagging 关联数: %d\n",
		time.Since(start).Seconds(), absDB, sizeMB,
		len(seedTags), *count, untaggedCount, singleTagCount, multiTagCount, totalTaggings,
	)
}

func appendUnique(arr []int, v int) []int {
	for _, x := range arr {
		if x == v {
			return arr
		}
	}
	return append(arr, v)
}

func fatalf(format string, args ...any) {
	fmt.Fprintf(os.Stderr, format+"\n", args...)
	os.Exit(1)
}
