import { categories, statusLabels } from "@/lib/labels";
import { sortLabels, type Filters } from "./useRequestFilters";

export function RequestFilters({
  filters,
  update,
}: {
  filters: Filters;
  update: (changes: Partial<Filters>) => void;
}) {
  return (
    <div className="filters" role="search" aria-label="구매요청 필터">
      <label>
        검색
        <input
          type="search"
          value={filters.q}
          placeholder="제목 또는 설명 검색"
          onChange={(event) => update({ q: event.target.value })}
        />
      </label>
      <label>
        카테고리
        <select
          value={filters.category}
          onChange={(event) =>
            update({ category: event.target.value as Filters["category"] })
          }
        >
          <option value="">전체 카테고리</option>
          {Object.entries(categories).map(([key, value]) => (
            <option key={key} value={key}>
              {value.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        상태
        <select
          value={filters.status}
          onChange={(event) =>
            update({ status: event.target.value as Filters["status"] })
          }
        >
          <option value="">전체 상태</option>
          {Object.entries(statusLabels).map(([key, value]) => (
            <option key={key} value={key}>
              {value}
            </option>
          ))}
        </select>
      </label>
      <label>
        정렬
        <select
          value={filters.sort}
          onChange={(event) =>
            update({ sort: event.target.value as Filters["sort"] })
          }
        >
          {Object.entries(sortLabels).map(([key, value]) => (
            <option key={key} value={key}>
              {value}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
