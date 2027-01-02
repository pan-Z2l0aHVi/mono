package maplayout

import (
	"encoding/binary"
	"fmt"
	"hash/fnv"
	"math"
	"sort"
)

// StarInput 是星系布局中单颗候选恒星（标签）的标识输入；
// 恒星关联资源数与恒星间共现引力均由 Resources 的归属关系唯一确定性推导。
type StarInput struct {
	TagID string
}

// ResourceInput 是星系布局中单份资源的结构输入（含确定性轨道排序所需的 CreatedAt 与有序 TagIDs）。
// TagIDs 为空表示彗星（Comet），长度为 1 表示专属行星（S 型），≥2 表示共享行星（P 型）。
type ResourceInput struct {
	ResourceID string
	CreatedAt  int64
	TagIDs     []string
}

// UniverseInput 是星系图确定性布局计算的完整结构输入（不含标题、颜色、缩略图等元数据）。
// Stars 非空时用于限定合法标签集合（0 资源空标签仍自动排除）；恒星计数与引力边均由 Resources 推导。
type UniverseInput struct {
	Stars     []StarInput
	Resources []ResourceInput
}

// OrbitKind 区分天体的椭圆轨道类型（专属行星、共享行星、跨星系彗星）。
type OrbitKind string

const (
	OrbitKindExclusive OrbitKind = "exclusive"
	OrbitKindShared    OrbitKind = "shared"
	OrbitKindComet     OrbitKind = "comet"
)

// OrbitParams 描述单颗天体的静态开普勒椭圆轨道参数；前端仅按连续公转时钟做三角求值。
type OrbitParams struct {
	Kind         OrbitKind
	SemiMajor    float64
	SemiMinor    float64
	FocusShift   float64
	Rotation     float64
	InitialPhase float64
	AngularSpeed float64
}

// StarLayout 是单颗恒星在宇宙世界坐标系中的静态几何参数。
type StarLayout struct {
	TagID          string
	NodeID         string
	SystemID       int
	X              float64
	Y              float64
	LocalX         float64
	LocalY         float64
	Radius         float64
	EnvelopeRadius float64
	TiltAngle      float64
	Degree         int
	ResourceCount  int
	TopPriority    bool
}

// PlanetLayout 是单颗行星（专属或共享）在宇宙世界坐标系中的初始位置与轨道参数。
type PlanetLayout struct {
	ResourceID   string
	SystemID     int
	AnchorNodeID string
	StarIDs      []string
	Shared       bool
	X            float64
	Y            float64
	Radius       float64
	Orbit        OrbitParams
}

// CometLayout 是单颗无标签资源绕银心黑洞高偏心大椭圆轨道的初始位置与轨道参数。
type CometLayout struct {
	ResourceID string
	X          float64
	Y          float64
	Radius     float64
	TailAngle  float64
	Orbit      OrbitParams
}

// GravityLinkLayout 是恒星间共现引力线的拓扑与星系归属。
type GravityLinkLayout struct {
	SourceTagID string
	TargetTagID string
	SystemID    int
	Weight      int
}

// StarNodeLayout 是层级多恒星树中的一个节点（叶子为恒星，内部节点为子树质心）。
// LocalX/LocalY 为相对父节点质心的 t=0 偏移；AngularSpeed 驱动左右子节点绕本节点质心公转。
type StarNodeLayout struct {
	ID             string
	SystemID       int
	ParentID       string
	Kind           string
	StarID         string
	LeftID         string
	RightID        string
	Mass           float64
	EnvelopeRadius float64
	LocalX         float64
	LocalY         float64
	AngularSpeed   float64
	X              float64
	Y              float64
}

// StarSystemLayout 是单个星系（连通分量）在银河三旋臂上的锚点与包络参数。
type StarSystemLayout struct {
	ID               int
	MultiStar        bool
	ArmIndex         int
	SpiralT          float64
	CenterX          float64
	CenterY          float64
	OrbitRadius      float64
	InitialAngle     float64
	AngularSpeed     float64
	CoreAngularSpeed float64
	BoundingRadius   float64
	StarIDs          []string
}

// UniverseBounds 是包含全部星系与深空外环彗星的全宇宙世界包围盒。
type UniverseBounds struct {
	MinX float64
	MaxX float64
	MinY float64
	MaxY float64
}

// UniverseLayout 是一次确定性星系布局计算的完整输出。
type UniverseLayout struct {
	Systems               []StarSystemLayout
	Stars                 []StarLayout
	Nodes                 []StarNodeLayout
	Planets               []PlanetLayout
	Comets                []CometLayout
	GravityLinks          []GravityLinkLayout
	SystemsEnvelopeRadius float64
	MaxSpiralT            float64
	GalacticAngularSpeed  float64
	TotalCometCount       int
	Bounds                UniverseBounds
	TopologyHash          string
}

// ComputeOptions 控制星系布局计算的可选裁剪行为（如跳过全量彗星轨道排布以节省骨架阶段开销）。
type ComputeOptions struct {
	SkipComets bool
}

const (
	planetRadius             = 7.5
	sharedPlanetRadius       = 8.0
	starMinRadius            = planetRadius * 1.6 // 12.0：整体收敛恒星体积，仍明显大于行星本体
	starMaxRadius            = planetRadius * 2.8 // 21.0：恒星视觉半径上限（最小/最大星比 1.75×）
	starVisualHaloFactor     = 2.1                // 对齐前端单层光晕基值 r*2.1
	starVisualHaloPad        = 3.0                // 覆盖光晕 3px 屏幕留白（按 1:1 缩放折算为世界单位）
	planetVisualRadius       = 25.5               // 覆盖微观行星外环 + 装饰环/微缩卫星最大包络
	sharedPlanetVisualRadius = 28.0               // 覆盖微观共享行星外环 + 装饰环/微缩卫星最大包络
	cometRadius              = 5.2
	cometVisualRadius        = 8.2
	minBodyClearance         = 14.0 // 任意两天体可视外缘间保底净空距离
	sOrbitNearGap            = 58.0 // 近恒星 S 型轨道间距：留出卫星/土星环净空防碰撞
	sOrbitFarGap             = 26.0 // 远轨道 S 型紧凑间距：严格大于微观行星外环直径（当前 2*9.3=18.6，保留余量）防本体碰撞
	pOrbitNearGap            = 62.0 // 近多星核 P 型轨道间距：留出卫星/土星环净空
	pOrbitFarGap             = 29.0 // 远轨道 P 型紧凑间距：严格大于微观共享行星外环直径（当前 2*10.16=20.32，保留余量）
	orbitGapDecay            = 3.5  // 轨道间距从 nearGap 指数衰减到 farGap 的特征圈数
	labelSafeBand            = 28.0
	focusEcc                 = 0.16
	innerCorridor            = 240.0
	hierarchyCorridor        = 32.0
	hierarchyMaxNodeOmega    = 0.34                                                  // 单层集群节点角速度上限（周期 ≥ 18.48s）
	hierarchyMaxNodeLinearV  = 110.0                                                 // 最内层（height=1）单层集群节点对最远叶恒星的线速度贡献上限（wu/s）
	hierarchyHeightDecay     = 0.42                                                  // 每向外一层（height+1）角速度目标衰减比，拉大内外层转速差并防止相邻父子反号抵消
	hierarchyLinearVDecay    = 0.42                                                  // 每向外一层（height+1）单层线速预算衰减比，保证任意深度叠加线速几何级数收敛
	hierarchyNodeSpeedJitter = 0.28                                                  // 同 height 不同节点按稳定 node id 哈希的 ±28% 速度差异带（1.78×）；满足 (1/0.42)*(0.72/1.28)≈1.339>1
	hierarchyMaxCumOmega     = hierarchyMaxNodeOmega / (1 - hierarchyHeightDecay)    // 任意叶恒星累计角速度解析上界（≈ 0.586 rad/s，60Hz 单帧步长 ≤ 0.0098 rad）
	hierarchyMaxLeafLinearV  = hierarchyMaxNodeLinearV / (1 - hierarchyLinearVDecay) // 任意叶恒星最坏共线叠加线速解析上界（≈ 189.66 wu/s，均方根解析上界 ≈ 121.21 wu/s）
	hierarchyMinOrbitDepth   = 16
	hierarchyMaxCompleteTags = 24
	systemGap                = 340.0
	singleStarGap            = 460.0
	galacticCoreVoid         = 280.0
	cometBasePureEnvR        = 620.0
	cometPureMinPeri         = 140.0
	cometMinEcc              = 0.48
	cometMaxEcc              = 0.72
	cometFloorEcc            = 0.20
	cometMaxExtraMargin      = 1800.0
	cometMaxCountExtraMargin = 600.0
	cometMaxPeriLinearV      = 130.0
	cometMinAngularSpeed     = 0.010
	cometPhaseSearchSteps    = 64
	numSpiralArms            = 3
	spiralR0                 = 620.0
	spiralK                  = 0.52
	spiralKneeT              = 4.2 // 混合对数-阿基米德螺线拐点，外圈等臂距线性扩展
	galacticAngularSpeed     = -0.0125
	coreMinAngularSpeed      = 0.080
	coreMaxAngularSpeed      = 0.340
)

func starVisualRadius(radius float64) float64 {
	return radius*starVisualHaloFactor + starVisualHaloPad
}

var goldenAngle = math.Pi * (3 - math.Sqrt(5))

type normalizedUniverse struct {
	activeStarIDs []string
	resources     []ResourceInput
}

type pairKey struct {
	a, b string
}

type starWork struct {
	tagID            string
	resourceCount    int
	exclusivePlanets []ResourceInput
	radius           float64
	envRadius        float64
	tiltAngle        float64
	localX           float64
	localY           float64
	worldX           float64
	worldY           float64
	systemID         int
	degree           int
	topPriority      bool
	sPlanets         []PlanetLayout
}

type systemWork struct {
	id               int
	minTagID         string
	multiStar        bool
	stars            []*starWork
	root             *hierarchyNode
	nodes            []*hierarchyNode
	leafByStarID     map[string]*hierarchyNode
	shared           []ResourceInput
	pPlanets         []PlanetLayout
	links            []GravityLinkLayout
	armIndex         int
	spiralT          float64
	centerX          float64
	centerY          float64
	coreAngularSpeed float64
	boundingR        float64
}

type hierarchyNode struct {
	id           string
	systemID     int
	parent       *hierarchyNode
	kind         string
	starID       string
	left         *hierarchyNode
	right        *hierarchyNode
	depth        int
	height       int
	leafCount    int
	minTagID     string
	maxTagID     string
	mass         float64
	envRadius    float64
	localX       float64
	localY       float64
	x            float64
	y            float64
	angularSpeed float64
	pPlanets     []PlanetLayout
	star         *starWork
}

// normalizeUniverseInput 过滤零资源空标签与重复归属，产出与输入顺序无关的规范化结构。
func normalizeUniverseInput(input UniverseInput) normalizedUniverse {
	declaredStars := make(map[string]struct{}, len(input.Stars))
	for _, s := range input.Stars {
		if s.TagID != "" {
			declaredStars[s.TagID] = struct{}{}
		}
	}
	filterDeclared := len(declaredStars) > 0

	// 按 ResourceID 去重并排序，保证哈希与布局完全确定。
	resByID := make(map[string]ResourceInput, len(input.Resources))
	for _, r := range input.Resources {
		if r.ResourceID == "" {
			continue
		}
		validSet := make(map[string]struct{}, len(r.TagIDs))
		validTags := make([]string, 0, len(r.TagIDs))
		for _, tid := range r.TagIDs {
			if tid == "" {
				continue
			}
			if filterDeclared {
				if _, ok := declaredStars[tid]; !ok {
					continue
				}
			}
			if _, dup := validSet[tid]; dup {
				continue
			}
			validSet[tid] = struct{}{}
			validTags = append(validTags, tid)
		}
		sort.Strings(validTags)
		resByID[r.ResourceID] = ResourceInput{
			ResourceID: r.ResourceID,
			CreatedAt:  r.CreatedAt,
			TagIDs:     validTags,
		}
	}

	resources := make([]ResourceInput, 0, len(resByID))
	activeSet := make(map[string]struct{}, len(declaredStars))
	for _, r := range resByID {
		resources = append(resources, r)
		for _, tid := range r.TagIDs {
			activeSet[tid] = struct{}{}
		}
	}
	sort.Slice(resources, func(i, j int) bool {
		return resources[i].ResourceID < resources[j].ResourceID
	})

	activeStarIDs := make([]string, 0, len(activeSet))
	for tid := range activeSet {
		activeStarIDs = append(activeStarIDs, tid)
	}
	sort.Strings(activeStarIDs)

	return normalizedUniverse{
		activeStarIDs: activeStarIDs,
		resources:     resources,
	}
}

// UniverseTopologyHash 计算 64 位 FNV-1a 结构哈希作为星系布局缓存键。
// 仅纳入有资源标签的有序 tag_id 集合，以及全量资源（含无标签彗星）的有序 resource_id、
// 不可变 created_at 与有序归属 tag_ids；标题、备注、缩略图、可用性、标签名与颜色变更不影响哈希。
func UniverseTopologyHash(input UniverseInput) string {
	norm := normalizeUniverseInput(input)
	return hashNormalizedUniverse(norm)
}

func hashNormalizedUniverse(norm normalizedUniverse) string {
	h := fnv.New64a()
	var buf [8]byte
	for _, tid := range norm.activeStarIDs {
		_, _ = h.Write([]byte{'S'})
		_, _ = h.Write([]byte(tid))
		_, _ = h.Write([]byte{0})
	}
	for _, r := range norm.resources {
		_, _ = h.Write([]byte{'R'})
		_, _ = h.Write([]byte(r.ResourceID))
		_, _ = h.Write([]byte{0})
		binary.LittleEndian.PutUint64(buf[:], uint64(r.CreatedAt))
		_, _ = h.Write(buf[:])
		binary.LittleEndian.PutUint64(buf[:], uint64(len(r.TagIDs)))
		_, _ = h.Write(buf[:])
		for _, tid := range r.TagIDs {
			_, _ = h.Write([]byte{'T'})
			_, _ = h.Write([]byte(tid))
			_, _ = h.Write([]byte{0})
		}
	}
	return fmt.Sprintf("%016x", h.Sum64())
}
