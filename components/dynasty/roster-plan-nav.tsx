import { Tabs } from './tabs';

type RosterPlanView = 'planning' | 'retention' | 'draft';

// Home, the calendar and remembered Team tabs already link to these individual views.
export function rosterPlanView(section: string): RosterPlanView | null {
  return section === 'planning' || section === 'retention' || section === 'draft' ? section : null;
}

export function RosterPlanNav({
  view,
  onChange,
  draftLabel,
}: {
  view: RosterPlanView;
  onChange: (view: RosterPlanView) => void;
  draftLabel: 'NFL draft' | 'NBA draft';
}) {
  return (
    <Tabs<RosterPlanView>
      label="Roster plan views"
      level={2}
      value={view}
      onChange={onChange}
      items={[
        ['planning', 'Next season'],
        ['retention', 'Retention'],
        ['draft', draftLabel + ' history'],
      ]}
    />
  );
}
