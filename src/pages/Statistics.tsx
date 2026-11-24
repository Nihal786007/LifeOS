import {
  useEffect,
  useMemo,
  useState,
} from "react";

import AtlasReport from "../components/statistics/AtlasReport";
import Button from "../components/ui/Button";

import StatisticsPieChart from "../components/StatisticsPieChart";

import AnalyticsPeriodSwitcher from "../components/analytics/AnalyticsPeriodSwitcher";
import AnalyticsSummaryGrid from "../components/analytics/AnalyticsSummaryGrid";
import AnalyticsTrendChart from "../components/analytics/AnalyticsTrendChart";
import AnalyticsBarChart from "../components/analytics/AnalyticsBarChart";
import AnalyticsHeatmap from "../components/analytics/AnalyticsHeatmap";
import AnalyticsEffortDistribution from "../components/analytics/AnalyticsEffortDistribution";
import AnalyticsPriorityExecution from "../components/analytics/AnalyticsPriorityExecution";
import AnalyticsXPBreakdown from "../components/analytics/AnalyticsXPBreakdown";
import AnalyticsPersonalBests from "../components/analytics/AnalyticsPersonalBests";
import AnalyticsPeriodComparison from "../components/analytics/AnalyticsPeriodComparison";

import type {
  AnalyticsPeriod,
} from "../components/analytics/AnalyticsPeriodSwitcher";

import {
  useTasks,
} from "../context/TaskContext";

import {
  useLifeGoals,
} from "../context/LifeGoalsContext";

import {
  useMonthlyPlanning,
} from "../context/MonthlyPlanningContext";

import {
  useWeeklyPlanning,
} from "../context/WeeklyPlanningContext";

import {
  ExecutionHistoryService,
} from "../services/ExecutionHistoryService";

import {
  AnalyticsEngine,
} from "../engines/AnalyticsEngine";

import {
  AnalyticsInsightEngine,
} from "../engines/AnalyticsInsightEngine";

import type {
  ExecutionRecord,
} from "../shared/execution";

import Card from "../components/ui/Card";
import PageHero from "../components/ui/PageHero";

// ==========================================
// Types
// ==========================================

type TrendMetric =
  | "tasks"
  | "xp";

type BarMetric =
  | "tasks"
  | "completion"
  | "xp";

// ==========================================
// Helpers
// ==========================================

function formatMonthDay(
  value: string
): string {
  const [
    year,
    month,
    day,
  ] = value
    .split("-")
    .map(Number);

  const date =
    new Date(
      year,
      month - 1,
      day
    );

  return date.toLocaleDateString(
    undefined,
    {
      month:
        "short",

      day:
        "numeric",
    }
  );
}

// ==========================================
// Page
// ==========================================

export default function Statistics({ onEmptyTasks }: { onEmptyTasks?: () => void } = {}) {
  // ========================================
  // Canonical Planning State
  // ========================================

  const {
    tasks,
  } = useTasks();

  const {
    lifeGoals,
  } = useLifeGoals();

  const {
    monthlyPlans,
  } = useMonthlyPlanning();

  const {
    weeklyTargets,
  } = useWeeklyPlanning();

  // ========================================
  // Stable Reference Date
  // ========================================

  const referenceDate =
    useMemo(
      () =>
        new Date(),
      []
    );

  // ========================================
  // UI State
  // ========================================

  const [
    period,
    setPeriod,
  ] =
    useState<AnalyticsPeriod>(
      "week"
    );

  const [
    trendMetric,
    setTrendMetric,
  ] =
    useState<TrendMetric>(
      "tasks"
    );

  const [
    barMetric,
    setBarMetric,
  ] =
    useState<BarMetric>(
      "tasks"
    );

  // ========================================
  // Execution History
  // ========================================

  const [
    executionRecords,
    setExecutionRecords,
  ] =
    useState<ExecutionRecord[]>(
      () =>
        ExecutionHistoryService.getAll()
    );

  useEffect(() => {
    function refreshHistory() {
      setExecutionRecords(
        ExecutionHistoryService.getAll()
      );
    }

    refreshHistory();

    const unsubscribe =
      ExecutionHistoryService.subscribe(
        refreshHistory
      );

    return unsubscribe;
  }, []);

  // ========================================
  // Analytics State
  // ========================================

  const analyticsState =
    useMemo(
      () => ({
        tasks,

        executionRecords,
      }),
      [
        tasks,
        executionRecords,
      ]
    );

  const relationshipAnalyticsState =
    useMemo(
      () => ({
        tasks,

        executionRecords,

        lifeGoals,

        monthlyTargets:
          monthlyPlans,

        weeklyTargets,
      }),
      [
        tasks,
        executionRecords,
        lifeGoals,
        monthlyPlans,
        weeklyTargets,
      ]
    );

  // ========================================
  // Canonical Analytics
  // ========================================

  const analytics =
    useMemo(
      () =>
        AnalyticsEngine.analyze(
          analyticsState,
          referenceDate
        ),
      [
        analyticsState,
        referenceDate,
      ]
    );

  const {
    overall,
    today,
    week,
    month,
    year,
  } = analytics;

  // ========================================
  // Selected Period
  // ========================================

  const selectedAnalytics =
    useMemo(() => {
      switch (period) {
        case "today":
          return {
            label:
              "Today",

            completionRate:
              today.completionRate,

            completedTasks:
              today.completedTasks,

            completedDueTasks:
              today.completedDueTasks,

            pendingTasks:
              today.pendingTasks,

            xpEarned:
              today.xpEarned,

            activeDays:
              undefined,

            totalDays:
              undefined,
          };

        case "month":
          return {
            label:
              month.monthLabel,

            completionRate:
              month.completionRate,

            completedTasks:
              month.completedTasks,

            completedDueTasks:
              month.completedDueTasks,

            pendingTasks:
              month.pendingTasks,

            xpEarned:
              month.xpEarned,

            activeDays:
              month.activeDays,

            totalDays:
              month.totalDays,
          };

        case "year":
          return {
            label:
              String(
                year.year
              ),

            completionRate:
              year.completionRate,

            completedTasks:
              year.completedTasks,

            completedDueTasks:
              year.completedDueTasks,

            pendingTasks:
              year.pendingTasks,

            xpEarned:
              year.xpEarned,

            activeDays:
              year.activeDays,

            totalDays:
              year.totalDays,
          };

        case "week":
        default:
          return {
            label:
              `${week.weekStartDate} → ${week.weekEndDate}`,

            completionRate:
              week.completionRate,

            completedTasks:
              week.completedTasks,

            completedDueTasks:
              week.completedDueTasks,

            pendingTasks:
              week.pendingTasks,

            xpEarned:
              week.xpEarned,

            activeDays:
              undefined,

            totalDays:
              undefined,
          };
      }
    }, [
      period,
      today,
      week,
      month,
      year,
    ]);

  // ========================================
  // Selected Trend
  // ========================================

  const trendData =
    useMemo(() => {
      switch (period) {
        case "today":
          return [
            {
              label:
                "Today",

              completedTasks:
                today.completedTasks,

              xpEarned:
                today.xpEarned,
            },
          ];

        case "month":
          return month.trend.map(
            (point) => ({
              label:
                formatMonthDay(
                  point.date
                ),

              completedTasks:
                point.completedTasks,

              xpEarned:
                point.xpEarned,
            })
          );

        case "year":
          return year.months.map(
            (point) => ({
              label:
                point.label,

              completedTasks:
                point.completedTasks,

              xpEarned:
                point.xpEarned,
            })
          );

        case "week":
        default:
          return week.trend.map(
            (point) => ({
              label:
                point.label,

              completedTasks:
                point.completedTasks,

              xpEarned:
                point.xpEarned,
            })
          );
      }
    }, [
      period,
      today,
      week,
      month,
      year,
    ]);

  // ========================================
  // Bar Comparison Data
  // ========================================

  const barData =
    useMemo(() => {
      if (
        period ===
        "month"
      ) {
        return month.weeks.map(
          (point) => ({
            label:
              point.label,

            completedTasks:
              point.completedTasks,

            completionRate:
              point.completionRate,

            xpEarned:
              point.xpEarned,
          })
        );
      }

      if (
        period ===
        "year"
      ) {
        return year.months.map(
          (point) => ({
            label:
              point.label,

            completedTasks:
              point.completedTasks,

            completionRate:
              point.completionRate,

            xpEarned:
              point.xpEarned,
          })
        );
      }

      return [];
    }, [
      period,
      month,
      year,
    ]);

  // ========================================
  // Month Heatmap
  // ========================================

  const monthHeatmapData =
    useMemo(
      () =>
        month.trend.map(
          (point) => ({
            date:
              point.date,

            completedTasks:
              point.completedTasks,

            xpEarned:
              point.xpEarned,
          })
        ),
      [
        month,
      ]
    );

  // ========================================
  // Year Heatmap
  // ========================================

  const yearHeatmapData =
    useMemo(() => {
      const points = [];

      for (
        let monthIndex = 0;
        monthIndex < 12;
        monthIndex += 1
      ) {
        const monthAnalytics =
          AnalyticsEngine.getMonth(
            analyticsState,
            new Date(
              year.year,
              monthIndex,
              1
            )
          );

        points.push(
          ...monthAnalytics.trend.map(
            (point) => ({
              date:
                point.date,

              completedTasks:
                point.completedTasks,

              xpEarned:
                point.xpEarned,
            })
          )
        );
      }

      return points;
    }, [
      analyticsState,
      year.year,
    ]);

  const heatmapData =
    period ===
    "year"
      ? yearHeatmapData
      : monthHeatmapData;

  // ========================================
  // Effort Distribution
  // ========================================

  const effortAnalytics =
    useMemo(() => {
      switch (period) {
        case "today":
          return AnalyticsEngine.getDayEffort(
            relationshipAnalyticsState,
            referenceDate
          );

        case "month":
          return AnalyticsEngine.getMonthEffort(
            relationshipAnalyticsState,
            referenceDate
          );

        case "year":
          return AnalyticsEngine.getYearEffort(
            relationshipAnalyticsState,
            referenceDate
          );

        case "week":
        default:
          return AnalyticsEngine.getWeekEffort(
            relationshipAnalyticsState,
            referenceDate
          );
      }
    }, [
      period,
      relationshipAnalyticsState,
      referenceDate,
    ]);

  // ========================================
  // Priority Execution
  // ========================================

  const priorityAnalytics =
    useMemo(() => {
      switch (period) {
        case "today":
          return AnalyticsEngine.getDayPriorityExecution(
            analyticsState,
            referenceDate
          );

        case "month":
          return AnalyticsEngine.getMonthPriorityExecution(
            analyticsState,
            referenceDate
          );

        case "year":
          return AnalyticsEngine.getYearPriorityExecution(
            analyticsState,
            referenceDate
          );

        case "week":
        default:
          return AnalyticsEngine.getWeekPriorityExecution(
            analyticsState,
            referenceDate
          );
      }
    }, [
      period,
      analyticsState,
      referenceDate,
    ]);

  // ========================================
  // XP Breakdown
  // ========================================

  const xpBreakdown =
    useMemo(() => {
      switch (period) {
        case "today":
          return AnalyticsEngine.getDayXPBreakdown(
            analyticsState,
            referenceDate
          );

        case "month":
          return AnalyticsEngine.getMonthXPBreakdown(
            analyticsState,
            referenceDate
          );

        case "year":
          return AnalyticsEngine.getYearXPBreakdown(
            analyticsState,
            referenceDate
          );

        case "week":
        default:
          return AnalyticsEngine.getWeekXPBreakdown(
            analyticsState,
            referenceDate
          );
      }
    }, [
      period,
      analyticsState,
      referenceDate,
    ]);

  // ========================================
  // Previous-Period Comparison
  // ========================================

  const periodComparison =
    useMemo(() => {
      switch (period) {
        case "today":
          return AnalyticsEngine.getDayComparison(
            analyticsState,
            referenceDate
          );

        case "month":
          return AnalyticsEngine.getMonthComparison(
            analyticsState,
            referenceDate
          );

        case "year":
          return AnalyticsEngine.getYearComparison(
            analyticsState,
            referenceDate
          );

        case "week":
        default:
          return AnalyticsEngine.getWeekComparison(
            analyticsState,
            referenceDate
          );
      }
    }, [
      period,
      analyticsState,
      referenceDate,
    ]);

  // ========================================
  // Personal Bests
  // ========================================

  const personalBests =
    useMemo(
      () =>
        AnalyticsEngine.getPersonalBests(
          analyticsState,
          referenceDate
        ),
      [
        analyticsState,
        referenceDate,
      ]
    );

  // ========================================
  // Analytics Interpretation
  // ========================================

  const atlasIntelligence =
    useMemo(
      () =>
        AnalyticsInsightEngine.analyze({
          comparison:
            periodComparison,

          priority:
            priorityAnalytics,

          effort:
            effortAnalytics,

          xp:
            xpBreakdown,

          personalBests,
        }),
      [
        periodComparison,
        priorityAnalytics,
        effortAnalytics,
        xpBreakdown,
        personalBests,
      ]
    );

  // ========================================
  // Period Description
  // ========================================

  const periodDescription =
    useMemo(() => {
      switch (period) {
        case "today":
          return "Your execution activity for today.";

        case "month":
          return `Your performance across ${month.monthLabel}.`;

        case "year":
          return `Your execution journey across ${year.year}.`;

        case "week":
        default:
          return `Your performance from ${week.weekStartDate} to ${week.weekEndDate}.`;
      }
    }, [
      period,
      week,
      month,
      year,
    ]);

  // ========================================
  // Bar Labels
  // ========================================

  const barSectionTitle =
    period === "month"
      ? "Weekly Comparison"
      : "Monthly Comparison";

  const barSectionDescription =
    period === "month"
      ? "Compare your real calendar-week performance across this month."
      : "Compare your execution across every month of the year.";

  // ========================================
  // Heatmap Labels
  // ========================================

  const heatmapTitle =
    period === "month"
      ? "Monthly Consistency"
      : "Yearly Consistency";

  const heatmapDescription =
    period === "month"
      ? `See how consistently you showed up throughout ${month.monthLabel}.`
      : `See your execution consistency across every day of ${year.year}.`;

  // ========================================
  // UI
  // ========================================

  if (onEmptyTasks && executionRecords.length === 0) return <div className="mx-auto max-w-4xl space-y-4">
    <header className="lifeos-page-header">
      <h1 className="lifeos-page-title">Analytics</h1>
      <p className="lifeos-page-description">See where your time and effort go as you build a history of completed work.</p>
    </header>
    <Card>
      <h2 className="text-lg font-bold">Start with one task</h2>
      <p className="mt-2 text-sm text-lifeos-text-secondary">Complete a task, track a habit or finish a Focus session to see your progress here.</p>
      <Button className="mt-4" onClick={onEmptyTasks}>Open Tasks</Button>
    </Card>
  </div>;

  return (
    <div className="space-y-12">

      {/* ======================================
          Hero
      ====================================== */}

      <PageHero
        badge="Execution Intelligence"
        title="Analytics"
        description="See where your effort is going, measure your consistency, and turn real execution history into meaningful progress."
      >
        <Card className="border-lifeos-accent/20 bg-lifeos-accent/5">

          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-lifeos-accent">
            Lifetime Completion
          </p>

          <h2 className="mt-3 text-5xl font-bold text-lifeos-text">
            {
              overall.completionRate
            }%
          </h2>

          <p className="mt-3 text-sm text-lifeos-text-secondary">
            {
              overall.completedTasks
            }{" "}
            of{" "}
            {
              overall.totalTasks
            }{" "}
            tasks completed
          </p>

          <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-lifeos-elevated">

            <div
              className="h-full rounded-full bg-lifeos-accent transition-all duration-700"
              style={{
                width:
                  `${overall.completionRate}%`,
              }}
            />

          </div>

          <div className="mt-5 border-t border-lifeos-accent/10 pt-4">

            <p className="text-xs text-lifeos-muted">
              Lifetime XP
            </p>

            <p className="mt-1 text-xl font-bold text-lifeos-warning">
              +{
                overall.xpEarned
              }
            </p>

          </div>

        </Card>
      </PageHero>

      {/* ======================================
          Overview
      ====================================== */}

      <section className="space-y-6">

        <div className="flex flex-col gap-4 border-b border-lifeos-border/70 pb-5 lg:flex-row lg:items-end lg:justify-between">

          <div>

            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-lifeos-accent">
              Overview
            </p>

            <h2 className="mt-2 text-2xl font-bold text-lifeos-text">
              {
                selectedAnalytics.label
              }
            </h2>

            <p className="mt-1 text-sm text-lifeos-muted">
              {
                periodDescription
              }
            </p>

          </div>

          <AnalyticsPeriodSwitcher
            value={
              period
            }
            onChange={
              setPeriod
            }
          />

        </div>

        <AnalyticsSummaryGrid
          period={
            period
          }
          completionRate={
            selectedAnalytics.completionRate
          }
          completedTasks={
            selectedAnalytics.completedTasks
          }
          xpEarned={
            selectedAnalytics.xpEarned
          }
          pendingTasks={
            selectedAnalytics.pendingTasks
          }
          activeDays={
            selectedAnalytics.activeDays
          }
          totalDays={
            selectedAnalytics.totalDays
          }
        />

        {/* ====================================
            Primary Signal
        ==================================== */}

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(320px,0.72fr)]">

          <Card>

            <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">

              <div>

                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-lifeos-accent">
                  Momentum
                </p>

                <h2 className="mt-2 text-2xl font-bold text-lifeos-text">
                  Execution Trend
                </h2>

                <p className="mt-1 text-sm text-lifeos-muted">
                  How your execution moved through this period.
                </p>

              </div>

              <div className="inline-flex rounded-lg border border-lifeos-border bg-lifeos-app p-1">

                <button
                  type="button"
                  onClick={() =>
                    setTrendMetric(
                      "tasks"
                    )
                  }
                  className={`
                    rounded-md
                    px-4
                    py-2
                    text-xs
                    font-semibold
                    transition

                    ${
                      trendMetric ===
                      "tasks"
                        ? "bg-lifeos-accent/15 text-lifeos-accent"
                        : "text-lifeos-muted hover:text-lifeos-text-secondary"
                    }
                  `}
                >
                  Tasks
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setTrendMetric(
                      "xp"
                    )
                  }
                  className={`
                    rounded-md
                    px-4
                    py-2
                    text-xs
                    font-semibold
                    transition

                    ${
                      trendMetric ===
                      "xp"
                        ? "bg-lifeos-warning/15 text-lifeos-warning"
                        : "text-lifeos-muted hover:text-lifeos-text-secondary"
                    }
                  `}
                >
                  XP
                </button>

              </div>

            </div>

            <AnalyticsTrendChart
              data={
                trendData
              }
              metric={
                trendMetric
              }
            />

          </Card>

          <Card>

            <div className="mb-1">

              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-lifeos-success">
                Planned Work
              </p>

              <h2 className="mt-2 text-xl font-bold text-lifeos-text">
                Completion
              </h2>

              <p className="mt-1 text-sm text-lifeos-muted">
                Planned work completed versus remaining.
              </p>

            </div>

            <StatisticsPieChart
              completedTasks={
                selectedAnalytics.completedDueTasks
              }
              pendingTasks={
                selectedAnalytics.pendingTasks
              }
            />

            <div className="grid grid-cols-2 gap-3">

              <div className="rounded-lg border border-lifeos-success/10 bg-lifeos-success/5 p-3">

                <p className="text-[11px] text-lifeos-muted">
                  Completed
                </p>

                <p className="mt-1 text-lg font-bold text-lifeos-success">
                  {
                    selectedAnalytics.completedDueTasks
                  }
                </p>

              </div>

              <div className="rounded-lg border border-lifeos-warning/10 bg-lifeos-warning/5 p-3">

                <p className="text-[11px] text-lifeos-muted">
                  Remaining
                </p>

                <p className="mt-1 text-lg font-bold text-lifeos-warning">
                  {
                    selectedAnalytics.pendingTasks
                  }
                </p>

              </div>

            </div>

          </Card>

        </div>

        {/* ====================================
            Momentum Shift
        ==================================== */}

        <Card className="border-lifeos-border/80 bg-lifeos-app/20">

          <div className="mb-5">

            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-lifeos-accent">
              Momentum Shift
            </p>

            <h2 className="mt-2 text-xl font-bold text-lifeos-text">
              Previous Period
            </h2>

            <p className="mt-1 text-sm text-lifeos-muted">
              What improved, declined, or stayed unchanged.
            </p>

          </div>

          <AnalyticsPeriodComparison
            analytics={
              periodComparison
            }
          />

        </Card>

      </section>

      {/* ======================================
          Execution Quality
      ====================================== */}

      <section className="space-y-6">

        <div className="border-b border-lifeos-border/70 pb-4">

          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-lifeos-chart-secondary">
            Execution Quality
          </p>

          <h2 className="mt-2 text-2xl font-bold text-lifeos-text">
            Why your results look this way
          </h2>

          <p className="mt-1 max-w-2xl text-sm leading-6 text-lifeos-muted">
            Go beyond output volume and inspect priority, alignment, and the rewards created by your execution.
          </p>

        </div>

        <div className="grid gap-6 xl:grid-cols-2">

          <Card className="border-lifeos-border/80">

            <div className="mb-5">

              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-lifeos-danger">
                Importance
              </p>

              <h3 className="mt-2 text-xl font-bold text-lifeos-text">
                Priority Execution
              </h3>

              <p className="mt-1 text-sm text-lifeos-muted">
                Did the work that mattered most actually get done?
              </p>

            </div>

            <AnalyticsPriorityExecution
              analytics={
                priorityAnalytics
              }
            />

          </Card>

          <Card className="border-lifeos-border/80">

            <div className="mb-5">

              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-lifeos-chart-secondary">
                Alignment
              </p>

              <h3 className="mt-2 text-xl font-bold text-lifeos-text">
                Where Your Effort Went
              </h3>

              <p className="mt-1 text-sm text-lifeos-muted">
                How completed work was distributed across your planning system.
              </p>

            </div>

            <AnalyticsEffortDistribution
              analytics={
                effortAnalytics
              }
            />

          </Card>

        </div>

        <Card className="border-lifeos-warning/10 bg-lifeos-warning/[0.025]">

          <div className="mb-5">

            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-lifeos-warning">
              Reward Intelligence
            </p>

            <h3 className="mt-2 text-xl font-bold text-lifeos-text">
              XP Breakdown
            </h3>

            <p className="mt-1 text-sm text-lifeos-muted">
              Every XP point traced back to real execution history.
            </p>

          </div>

          <AnalyticsXPBreakdown
            analytics={
              xpBreakdown
            }
          />

        </Card>

      </section>

      {/* ======================================
          Long-Range Patterns
      ====================================== */}

      {(
        period === "month" ||
        period === "year"
      ) && (
        <section className="space-y-6">

          <div className="border-b border-lifeos-border/70 pb-4">

            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-lifeos-accent">
              Long-Range Patterns
            </p>

            <h2 className="mt-2 text-2xl font-bold text-lifeos-text">
              Performance over time
            </h2>

            <p className="mt-1 max-w-2xl text-sm leading-6 text-lifeos-muted">
              Step back from individual tasks and inspect the larger pattern of execution and consistency.
            </p>

          </div>

          <Card className="border-lifeos-border/80">

            <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">

              <div>

                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-lifeos-chart-secondary">
                  Comparison
                </p>

                <h3 className="mt-2 text-xl font-bold text-lifeos-text">
                  {
                    barSectionTitle
                  }
                </h3>

                <p className="mt-1 text-sm text-lifeos-muted">
                  {
                    barSectionDescription
                  }
                </p>

              </div>

              <div className="inline-flex flex-wrap rounded-lg border border-lifeos-border bg-lifeos-app p-1">

                <button
                  type="button"
                  onClick={() =>
                    setBarMetric(
                      "tasks"
                    )
                  }
                  className={`
                    rounded-md
                    px-4
                    py-2
                    text-xs
                    font-semibold
                    transition

                    ${
                      barMetric ===
                      "tasks"
                        ? "bg-lifeos-accent/15 text-lifeos-accent"
                        : "text-lifeos-muted hover:text-lifeos-text-secondary"
                    }
                  `}
                >
                  Tasks
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setBarMetric(
                      "completion"
                    )
                  }
                  className={`
                    rounded-md
                    px-4
                    py-2
                    text-xs
                    font-semibold
                    transition

                    ${
                      barMetric ===
                      "completion"
                        ? "bg-lifeos-success/15 text-lifeos-success"
                        : "text-lifeos-muted hover:text-lifeos-text-secondary"
                    }
                  `}
                >
                  Completion
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setBarMetric(
                      "xp"
                    )
                  }
                  className={`
                    rounded-md
                    px-4
                    py-2
                    text-xs
                    font-semibold
                    transition

                    ${
                      barMetric ===
                      "xp"
                        ? "bg-lifeos-warning/15 text-lifeos-warning"
                        : "text-lifeos-muted hover:text-lifeos-text-secondary"
                    }
                  `}
                >
                  XP
                </button>

              </div>

            </div>

            <AnalyticsBarChart
              data={
                barData
              }
              metric={
                barMetric
              }
            />

          </Card>

          <Card className="border-lifeos-border/80">

            <div className="mb-5">

              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-lifeos-accent">
                Consistency
              </p>

              <h3 className="mt-2 text-xl font-bold text-lifeos-text">
                {
                  heatmapTitle
                }
              </h3>

              <p className="mt-1 text-sm text-lifeos-muted">
                {
                  heatmapDescription
                }
              </p>

            </div>

            <AnalyticsHeatmap
              data={
                heatmapData
              }
              mode={
                period
              }
            />

          </Card>

        </section>
      )}

      {/* ======================================
          Records & Reflection
      ====================================== */}

      <section className="space-y-6">

        <div className="border-b border-lifeos-border/70 pb-4">

          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-lifeos-warning">
            Records & Reflection
          </p>

          <h2 className="mt-2 text-2xl font-bold text-lifeos-text">
            Your execution history
          </h2>

          <p className="mt-1 max-w-2xl text-sm leading-6 text-lifeos-muted">
            Records are secondary to today’s work, but they reveal what your best execution has looked like.
          </p>

        </div>

        <Card className="border-lifeos-border/80 bg-lifeos-app/20">

          <div className="mb-5">

            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-lifeos-warning">
              Personal Records
            </p>

            <h3 className="mt-2 text-xl font-bold text-lifeos-text">
              Personal Bests
            </h3>

            <p className="mt-1 text-sm text-lifeos-muted">
              Your strongest execution records discovered from historical activity.
            </p>

          </div>

          <AnalyticsPersonalBests
            analytics={
              personalBests
            }
          />

        </Card>

      </section>

      {/* ======================================
          Analytics Interpretation
      ====================================== */}

      <section className="space-y-5">

        <div className="border-b border-lifeos-accent/10 pb-4">

          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-lifeos-accent">
            Interpretation
          </p>

          <h2 className="mt-2 text-2xl font-bold text-lifeos-text">
            Performance Insights
          </h2>

          <p className="mt-1 max-w-2xl text-sm leading-6 text-lifeos-muted">
            Deterministic interpretation of the signals above, grounded only in your actual execution data.
          </p>

        </div>

        <AtlasReport
          analytics={
            atlasIntelligence
          }
        />

      </section>

    </div>
  );
}
