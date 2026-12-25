package storage

import (
	"context"
	"database/sql"
	"strings"
)

// locationQueryBatch 是位置反查单条 IN 语句的安全参数上限：SQLite 变量上限有限，
// 超量的位置集合按批分片成多次查询并合并，而不是整体报错。
// var 仅为测试注入（缩小批次验证分片与合并）；生产代码不得在运行期改写。
var locationQueryBatch = 500

// 同时适配 *sql.Row 与 *sql.Rows 的行扫描入口，避免读写路径各自复制扫描逻辑。
type rowScanner interface {
	Scan(dest ...any) error
}

// 为 IN 子句生成与参数数量一致的占位符；调用方需保证 n > 0。
func placeholders(n int) string {
	return strings.TrimSuffix(strings.Repeat("?,", n), ",")
}

func chunkValues(values []string, size int) [][]string {
	chunks := make([][]string, 0, (len(values)+size-1)/size)
	for start := 0; start < len(values); start += size {
		end := start + size
		if end > len(values) {
			end = len(values)
		}
		chunks = append(chunks, values[start:end])
	}
	return chunks
}

// 遍历 rows 逐行扫描，统一收口 rows.Err() 检查与 nil→空切片归一；
// 新增列表扫描点默认继承正确语义，不必复制循环体。
func collectRows[T any](rows *sql.Rows, scan func(sc rowScanner) (T, error)) ([]T, error) {
	result := make([]T, 0)
	for rows.Next() {
		item, err := scan(rows)
		if err != nil {
			return nil, err
		}
		result = append(result, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return result, nil
}

func scanString(sc rowScanner) (string, error) {
	var id string
	err := sc.Scan(&id)
	return id, err
}

// 执行写语句并把“影响 0 行”映射为调用方指定的不存在哨兵，统一 not-found 语义。
func execAffected(ctx context.Context, q Queryer, notFound error, query string, args ...any) error {
	res, err := q.ExecContext(ctx, query, args...)
	if err != nil {
		return err
	}
	rows, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if rows == 0 {
		return notFound
	}
	return nil
}

// queryChunks 按 locationQueryBatch 分批执行 IN (...) 查询并合并结果，避免超量参数触发 SQLite 变量上限。
func queryChunks[T any](values []string, fn func(chunk []string) ([]T, error)) ([]T, error) {
	if len(values) == 0 {
		return []T{}, nil
	}
	out := make([]T, 0, len(values))
	for _, chunk := range chunkValues(values, locationQueryBatch) {
		part, err := fn(chunk)
		if err != nil {
			return nil, err
		}
		out = append(out, part...)
	}
	return out, nil
}

var _ Queryer = (*sql.DB)(nil)
var _ Queryer = (*sql.Tx)(nil)
