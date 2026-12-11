import { SearchInput } from '@emdash/ui/react/primitives';
import { observer } from 'mobx-react-lite';
import { getSidebarStore } from '@core/features/workbench/contributions/browser/app-stores';

export const ProjectsFilterInput = observer(function ProjectsFilterInput() {
  const store = getSidebarStore();
  if (!store.filterOpen) return null;

  return (
    <div className="px-3 pb-1">
      <SearchInput
        size="sm"
        autoFocus
        placeholder="Filter projects and tasks"
        aria-label="Filter projects and tasks"
        value={store.filterQuery}
        onChange={(event) => store.setFilterQuery(event.target.value)}
        onClear={() => store.setFilterQuery('')}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            store.closeFilter();
          }
        }}
      />
    </div>
  );
});
