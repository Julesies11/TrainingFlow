import { useMemo, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Gauge,
  HeartPulse,
  RotateCcw,
  Ruler,
  SlidersHorizontal,
  Timer,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  useSportTypes,
  useUpsertUserSportSettings,
  useUserSportSettings,
} from '@/hooks/use-training-data';
import { getContrastColor } from '@/services/training/calendar.utils';
import {
  buildUserSettingsMap,
  getEffortColor,
  getEffortLabel,
} from '@/services/training/effort-colors';
import {
  DEFAULT_EFFORT_IF,
  formatPaceSeconds,
  getEffortIF,
  getSportThresholdKind,
  parsePaceSeconds,
  tssPerHourFromIF,
} from '@/services/training/tss.utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface PendingThresholds {
  ftpWatts?: string;
  thresholdPaceStr?: string;
  lthrBpm?: string;
  effortIF?: Record<number, string>;
}

export function SportTypesPage() {
  const { data: sportTypes = [], isLoading: loadingSports } = useSportTypes();
  const { data: userSettings = [], isLoading: loadingSettings } =
    useUserSportSettings();
  const upsertSettings = useUpsertUserSportSettings();

  const settingsMap = useMemo(
    () => buildUserSettingsMap(userSettings),
    [userSettings],
  );

  const [pendingColors, setPendingColors] = useState<
    Record<string, Record<number, string>>
  >({});

  const [pendingLabels, setPendingLabels] = useState<
    Record<string, Record<number, string>>
  >({});

  const [pendingThresholds, setPendingThresholds] = useState<
    Record<string, PendingThresholds>
  >({});

  const [expandedIF, setExpandedIF] = useState<Record<string, boolean>>({});

  const getDisplayColor = (sportId: string, level: number): string => {
    if (pendingColors[sportId]?.[level]) return pendingColors[sportId][level];
    const st = sportTypes.find((s) => s.id === sportId);
    return getEffortColor(st, level, settingsMap.get(sportId));
  };

  const getDisplayLabel = (sportId: string, level: number): string => {
    if (pendingLabels[sportId]?.[level]) return pendingLabels[sportId][level];
    const st = sportTypes.find((s) => s.id === sportId);
    return getEffortLabel(st, level, settingsMap.get(sportId));
  };

  const getDisplayFtp = (sportId: string): string => {
    if (pendingThresholds[sportId]?.ftpWatts !== undefined) {
      return pendingThresholds[sportId].ftpWatts!;
    }
    const val = settingsMap.get(sportId)?.ftpWatts;
    return val ? String(val) : '';
  };

  const getDisplayPace = (sportId: string): string => {
    if (pendingThresholds[sportId]?.thresholdPaceStr !== undefined) {
      return pendingThresholds[sportId].thresholdPaceStr!;
    }
    return formatPaceSeconds(settingsMap.get(sportId)?.thresholdPaceSec);
  };

  const getDisplayLthr = (sportId: string): string => {
    if (pendingThresholds[sportId]?.lthrBpm !== undefined) {
      return pendingThresholds[sportId].lthrBpm!;
    }
    const val = settingsMap.get(sportId)?.lthrBpm;
    return val ? String(val) : '';
  };

  const getDisplayEffortIF = (sportId: string, level: number): string => {
    if (pendingThresholds[sportId]?.effortIF?.[level] !== undefined) {
      return pendingThresholds[sportId].effortIF![level];
    }
    return String(getEffortIF(level, settingsMap.get(sportId)));
  };

  const handleColorChange = (sportId: string, level: number, hex: string) => {
    setPendingColors((prev) => ({
      ...prev,
      [sportId]: { ...prev[sportId], [level]: hex },
    }));
  };

  const handleLabelChange = (sportId: string, level: number, label: string) => {
    setPendingLabels((prev) => ({
      ...prev,
      [sportId]: { ...prev[sportId], [level]: label },
    }));
  };

  const handleThresholdChange = (
    sportId: string,
    field: 'ftpWatts' | 'thresholdPaceStr' | 'lthrBpm',
    value: string,
  ) => {
    setPendingThresholds((prev) => ({
      ...prev,
      [sportId]: { ...prev[sportId], [field]: value },
    }));
  };

  const handleEffortIFChange = (
    sportId: string,
    level: number,
    value: string,
  ) => {
    setPendingThresholds((prev) => ({
      ...prev,
      [sportId]: {
        ...prev[sportId],
        effortIF: { ...prev[sportId]?.effortIF, [level]: value },
      },
    }));
  };

  const handleSaveSport = (sportId: string) => {
    const pendingC = pendingColors[sportId];
    const pendingL = pendingLabels[sportId];
    const pendingT = pendingThresholds[sportId];
    if (!pendingC && !pendingL && !pendingT) return;

    const st = sportTypes.find((s) => s.id === sportId);
    const existing = settingsMap.get(sportId);

    // Parse threshold inputs safely
    let ftpWatts: number | null | undefined = existing?.ftpWatts ?? null;
    if (pendingT?.ftpWatts !== undefined) {
      const parsed = parseInt(pendingT.ftpWatts, 10);
      ftpWatts = !isNaN(parsed) && parsed > 0 ? parsed : null;
    }

    let thresholdPaceSec: number | null | undefined =
      existing?.thresholdPaceSec ?? null;
    if (pendingT?.thresholdPaceStr !== undefined) {
      if (!pendingT.thresholdPaceStr.trim()) {
        thresholdPaceSec = null;
      } else {
        const parsed = parsePaceSeconds(pendingT.thresholdPaceStr);
        if (parsed === null) {
          toast.error('Enter threshold pace as mm:ss (e.g., 4:15 or 1:40)');
          return;
        }
        thresholdPaceSec = parsed;
      }
    }

    let lthrBpm: number | null | undefined = existing?.lthrBpm ?? null;
    if (pendingT?.lthrBpm !== undefined) {
      const parsed = parseInt(pendingT.lthrBpm, 10);
      lthrBpm = !isNaN(parsed) && parsed > 0 ? parsed : null;
    }

    const parseIf = (level: number, fallback?: number) => {
      const raw = pendingT?.effortIF?.[level];
      if (raw === undefined) return fallback ?? null;
      const num = parseFloat(raw);
      return !isNaN(num) && num > 0 && num <= 1.5 ? num : null;
    };

    upsertSettings.mutate(
      {
        sportTypeId: sportId,
        settings: {
          effort1Hex: pendingC?.[1] || existing?.effort1Hex || st?.effort1Hex,
          effort2Hex: pendingC?.[2] || existing?.effort2Hex || st?.effort2Hex,
          effort3Hex: pendingC?.[3] || existing?.effort3Hex || st?.effort3Hex,
          effort4Hex: pendingC?.[4] || existing?.effort4Hex || st?.effort4Hex,
          effort1Label:
            pendingL?.[1] || existing?.effort1Label || st?.effort1Label,
          effort2Label:
            pendingL?.[2] || existing?.effort2Label || st?.effort2Label,
          effort3Label:
            pendingL?.[3] || existing?.effort3Label || st?.effort3Label,
          effort4Label:
            pendingL?.[4] || existing?.effort4Label || st?.effort4Label,
          ftpWatts,
          thresholdPaceSec,
          lthrBpm,
          effort1IF: parseIf(1, existing?.effort1IF),
          effort2IF: parseIf(2, existing?.effort2IF),
          effort3IF: parseIf(3, existing?.effort3IF),
          effort4IF: parseIf(4, existing?.effort4IF),
        },
      },
      {
        onSuccess: () => {
          toast.success(`${st?.name || 'Sport'} settings saved`);
        },
      },
    );

    setPendingColors((prev) => {
      const next = { ...prev };
      delete next[sportId];
      return next;
    });
    setPendingLabels((prev) => {
      const next = { ...prev };
      delete next[sportId];
      return next;
    });
    setPendingThresholds((prev) => {
      const next = { ...prev };
      delete next[sportId];
      return next;
    });
  };

  const handleResetSport = (sportId: string) => {
    const st = sportTypes.find((s) => s.id === sportId);
    if (!st) return;

    upsertSettings.mutate({
      sportTypeId: sportId,
      settings: {
        effort1Hex: st.effort1Hex,
        effort2Hex: st.effort2Hex,
        effort3Hex: st.effort3Hex,
        effort4Hex: st.effort4Hex,
        effort1Label: st.effort1Label,
        effort2Label: st.effort2Label,
        effort3Label: st.effort3Label,
        effort4Label: st.effort4Label,
        effort1IF: null,
        effort2IF: null,
        effort3IF: null,
        effort4IF: null,
      },
    });

    setPendingColors((prev) => {
      const next = { ...prev };
      delete next[sportId];
      return next;
    });
    setPendingLabels((prev) => {
      const next = { ...prev };
      delete next[sportId];
      return next;
    });
    setPendingThresholds((prev) => {
      const next = { ...prev };
      delete next[sportId];
      return next;
    });
  };

  if (loadingSports || loadingSettings) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="text-muted-foreground text-sm">
          Loading sport types...
        </div>
      </div>
    );
  }

  return (
    <div className="container-fixed">
      <div className="flex flex-col gap-4">
        {/* Header */}
        <header className="flex flex-col sm:flex-row shrink-0 sm:items-center justify-between gap-3 px-4 pt-2">
          <div>
            <h1 className="text-2xl font-black lowercase tracking-tighter lg:text-3xl">
              sport types &amp; thresholds
            </h1>
            <p className="text-muted-foreground text-xs">
              Customize effort level colors, labels, and physiological
              thresholds (FTP, Threshold Pace, CSS, LTHR) used for TSS
              calculations
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            asChild
            className="gap-1.5 text-xs font-bold lowercase self-start sm:self-auto"
          >
            <Link to="/account/settings">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              pmc &amp; hr settings
            </Link>
          </Button>
        </header>

        {/* Sport type cards */}
        <div className="px-4 pb-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {sportTypes.map((st) => {
              const hasPending =
                !!pendingColors[st.id] ||
                !!pendingLabels[st.id] ||
                !!pendingThresholds[st.id];
              const thresholdKind = getSportThresholdKind(st);
              const isIFExpanded = !!expandedIF[st.id];

              return (
                <div
                  key={st.id}
                  className="bg-card overflow-hidden rounded-2xl border shadow-sm transition-all hover:shadow-md flex flex-col"
                >
                  {/* Color strip */}
                  <div className="flex h-3">
                    {[1, 2, 3, 4].map((level) => (
                      <div
                        key={level}
                        className="flex-1"
                        style={{
                          backgroundColor: getDisplayColor(st.id, level),
                        }}
                      />
                    ))}
                  </div>

                  <div className="p-5 flex-1 flex flex-col">
                    {/* Name & description */}
                    <div>
                      <h3 className="text-lg font-black lowercase tracking-tight">
                        {st.name}
                      </h3>
                      {st.description && (
                        <p className="text-muted-foreground mt-0.5 text-xs">
                          {st.description}
                        </p>
                      )}
                    </div>

                    {/* Pace info */}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {st.paceRelevant ? (
                        <>
                          <span className="bg-muted inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold">
                            <Ruler className="h-3 w-3" />
                            {st.distanceUnit || 'km'}
                          </span>
                          {st.paceUnit && (
                            <span className="bg-muted inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold">
                              <Timer className="h-3 w-3" />
                              {st.paceUnit}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-muted-foreground text-[10px]">
                          no pace tracking
                        </span>
                      )}
                    </div>

                    {/* Effort level color pickers */}
                    <div className="mt-4 grid grid-cols-4 gap-2">
                      {[1, 2, 3, 4].map((level) => {
                        const color = getDisplayColor(st.id, level);
                        const label = getDisplayLabel(st.id, level);
                        return (
                          <div key={level} className="flex flex-col gap-1.5">
                            <label className="relative cursor-pointer w-full">
                              <div
                                className={`flex h-14 w-full items-center justify-center rounded-lg text-sm font-black uppercase transition-all hover:scale-105 ${getContrastColor(color)}`}
                                style={{ backgroundColor: color }}
                              >
                                {level}
                              </div>
                              <input
                                type="color"
                                value={color}
                                onChange={(e) =>
                                  handleColorChange(
                                    st.id,
                                    level,
                                    e.target.value,
                                  )
                                }
                                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                              />
                            </label>
                            <Input
                              type="text"
                              value={label}
                              onChange={(e) =>
                                handleLabelChange(st.id, level, e.target.value)
                              }
                              placeholder={`Level ${level}`}
                              className="h-7 text-center text-[10px] font-semibold"
                            />
                          </div>
                        );
                      })}
                    </div>

                    {/* Physiological Thresholds (TrainingPeaks TSS inputs) */}
                    <div className="mt-4 rounded-xl border bg-muted/30 p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-1">
                          <Activity className="h-3 w-3 text-primary" />
                          tss thresholds
                        </span>
                        <span className="text-[9px] font-bold uppercase text-muted-foreground">
                          {thresholdKind === 'power'
                            ? 'Power TSS'
                            : thresholdKind === 'run_pace'
                              ? 'rTSS'
                              : thresholdKind === 'swim_pace'
                                ? 'sTSS (IF³)'
                                : 'hrTSS / estTSS'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        {thresholdKind === 'power' && (
                          <div className="space-y-1">
                            <Label className="text-[9px] font-bold uppercase text-muted-foreground flex items-center gap-1">
                              <Gauge className="h-2.5 w-2.5" />
                              ftp (watts)
                            </Label>
                            <Input
                              type="number"
                              min={50}
                              max={700}
                              placeholder="e.g. 250"
                              value={getDisplayFtp(st.id)}
                              onChange={(e) =>
                                handleThresholdChange(
                                  st.id,
                                  'ftpWatts',
                                  e.target.value,
                                )
                              }
                              className="h-8 text-xs font-semibold"
                            />
                          </div>
                        )}

                        {(thresholdKind === 'run_pace' ||
                          thresholdKind === 'swim_pace') && (
                          <div className="space-y-1">
                            <Label className="text-[9px] font-bold uppercase text-muted-foreground flex items-center gap-1">
                              <Timer className="h-2.5 w-2.5" />
                              {thresholdKind === 'swim_pace'
                                ? 'css (/100m)'
                                : 'threshold (/km)'}
                            </Label>
                            <Input
                              type="text"
                              placeholder={
                                thresholdKind === 'swim_pace' ? '1:40' : '4:15'
                              }
                              value={getDisplayPace(st.id)}
                              onChange={(e) =>
                                handleThresholdChange(
                                  st.id,
                                  'thresholdPaceStr',
                                  e.target.value,
                                )
                              }
                              className="h-8 text-xs font-semibold"
                            />
                          </div>
                        )}

                        <div className="space-y-1">
                          <Label className="text-[9px] font-bold uppercase text-muted-foreground flex items-center gap-1">
                            <HeartPulse className="h-2.5 w-2.5" />
                            lthr (bpm)
                          </Label>
                          <Input
                            type="number"
                            min={90}
                            max={220}
                            placeholder="e.g. 170"
                            value={getDisplayLthr(st.id)}
                            onChange={(e) =>
                              handleThresholdChange(
                                st.id,
                                'lthrBpm',
                                e.target.value,
                              )
                            }
                            className="h-8 text-xs font-semibold"
                          />
                        </div>
                      </div>

                      {/* Expandable Effort-to-IF calibration */}
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedIF((prev) => ({
                            ...prev,
                            [st.id]: !prev[st.id],
                          }))
                        }
                        className="flex w-full items-center justify-between pt-1 text-[10px] font-bold text-muted-foreground hover:text-foreground transition-colors"
                      >
                        <span>Effort IF / TSS per hr calibration</span>
                        {isIFExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>

                      {isIFExpanded && (
                        <div className="grid grid-cols-4 gap-1.5 pt-1">
                          {[1, 2, 3, 4].map((level) => {
                            const ifVal = getDisplayEffortIF(st.id, level);
                            const numIf =
                              parseFloat(ifVal) || DEFAULT_EFFORT_IF[level];
                            return (
                              <div key={level} className="space-y-1">
                                <Label className="block text-center text-[9px] font-bold text-muted-foreground">
                                  L{level} IF
                                </Label>
                                <Input
                                  type="number"
                                  step="0.01"
                                  min="0.3"
                                  max="1.3"
                                  value={ifVal}
                                  onChange={(e) =>
                                    handleEffortIFChange(
                                      st.id,
                                      level,
                                      e.target.value,
                                    )
                                  }
                                  className="h-7 px-1 text-center text-[10px] font-semibold"
                                />
                                <div className="text-center text-[9px] text-muted-foreground">
                                  ~{tssPerHourFromIF(numIf)}/hr
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Save / Reset buttons */}
                    <div className="mt-4 flex gap-2 pt-auto">
                      {hasPending && (
                        <Button
                          size="sm"
                          onClick={() => handleSaveSport(st.id)}
                          className="flex-1 text-[10px] font-black lowercase"
                        >
                          save settings
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleResetSport(st.id)}
                        className="gap-1 text-[10px] font-black lowercase"
                      >
                        <RotateCcw className="h-3 w-3" />
                        reset
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
