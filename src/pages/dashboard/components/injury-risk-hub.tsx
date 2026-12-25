import { memo, useState } from 'react';
import { Bike, Footprints, ShieldAlert } from 'lucide-react';
import {
  Event,
  Note,
  SportTypeRecord,
  UserProfile,
  UserSportSettings,
  Workout,
} from '@/types/training';
import { BikeRunRiskChartWidget } from './bike-run-risk-chart';
import { FormRiskChartWidget } from './form-risk-chart';
import { RunningInjuryChartWidget } from './running-injury-chart';

type HubTab = 'form' | 'running' | 'bikerun';

interface InjuryRiskHubProps {
  workouts: Workout[];
  events: Event[];
  notes?: Note[];
  sportMap: Map<string, SportTypeRecord>;
  userSettingsMap: Map<string, UserSportSettings>;
  profile?: UserProfile | null;
}

export const InjuryRiskHub = memo(function InjuryRiskHub({
  workouts,
  events,
  notes = [],
  sportMap,
  userSettingsMap,
  profile,
}: InjuryRiskHubProps) {
  const [activeTab, setActiveTab] = useState<HubTab>('form');

  return (
    <div className="bg-card overflow-hidden rounded-2xl border shadow-sm w-full">
      {/* Unified Hub Header + Tabs */}
      <div className="border-b bg-muted/40 px-3 py-3 sm:px-5 sm:py-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-primary shrink-0" />
            <h3 className="text-sm sm:text-base md:text-lg font-black lowercase tracking-tight">
              injury risk &amp; readiness
            </h3>
          </div>

          <div className="flex items-center gap-1 rounded-xl border bg-background p-1 shadow-sm max-w-full overflow-x-auto [scrollbar-width:none]">
            <button
              type="button"
              onClick={() => setActiveTab('form')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[10px] sm:text-xs font-black uppercase rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'form'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              form &amp; acwr
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('running')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[10px] sm:text-xs font-black uppercase rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'running'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Footprints className="h-3.5 w-3.5" />
              running risk
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('bikerun')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[10px] sm:text-xs font-black uppercase rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'bikerun'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Bike className="h-3.5 w-3.5" />
              bike + run
            </button>
          </div>
        </div>
      </div>

      {/* Active Tab Content */}
      <div>
        {activeTab === 'form' && (
          <FormRiskChartWidget
            workouts={workouts}
            events={events}
            notes={notes}
            sportMap={sportMap}
            userSettingsMap={userSettingsMap}
            profile={profile}
            embedded
          />
        )}
        {activeTab === 'running' && (
          <RunningInjuryChartWidget
            workouts={workouts}
            events={events}
            notes={notes}
            sportMap={sportMap}
            embedded
          />
        )}
        {activeTab === 'bikerun' && (
          <BikeRunRiskChartWidget
            workouts={workouts}
            events={events}
            notes={notes}
            sportMap={sportMap}
            userSettingsMap={userSettingsMap}
            profile={profile}
            embedded
          />
        )}
      </div>
    </div>
  );
});
