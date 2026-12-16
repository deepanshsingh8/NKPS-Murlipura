"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminFetch, adminDelete } from "@nkps/shared/lib/admin-api";
import { Button } from "@nkps/shared/components/ui/button";
import { Card, CardContent } from "@nkps/shared/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@nkps/shared/components/ui/dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@nkps/shared/components/ui/tabs";
import { HoldButton } from "@nkps/shared/components/ui/hold-button";
import { SkeletonHandoff } from "@nkps/shared/components/ui/skeleton-handoff";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { formatClassName } from "@nkps/shared/lib/utils";
import { BasicRulesTab } from "@/components/result-master/BasicRulesTab";
import { SubjectsTab } from "@/components/result-master/SubjectsTab";
import { AdvancedTab } from "@/components/result-master/AdvancedTab";
import { PreviewTab } from "@/components/result-master/PreviewTab";
import {
  ExamPageHeader,
  ExamScopeBar,
  PickFirst,
} from "@/components/exams/ExamPageHeader";
import { useExamScope } from "@/components/exams/ExamScope";
import type { ExamConfigWithType } from "@/components/result-master/helpers";
import type { GradeScale } from "@/lib/grading";
import type { ResultMaster, ResultMasterSubject } from "@nkps/shared/types";
import { Bone, FieldBones } from "@/components/exams/Bones";

interface LoadedBundle {
  master: ResultMaster | null;
  subjects: ResultMasterSubject[];
  exam_configs: ExamConfigWithType[];
  grade_scales: GradeScale[];
}

type TabKey = "basic" | "subjects" | "advanced" | "preview";

export default function AdminResultMasterPage() {
  const {
    classId: urlClassId,
    yearId: scopeYearId,
    selectedClass,
    session,
    loading: scopeLoading,
    leaveSafely,
  } = useExamScope();
  const urlYearId = scopeYearId ?? "";

  const [bundle, setBundle] = useState<LoadedBundle | null>(null);
  const [bundleLoading, setBundleLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<TabKey>("basic");

  // --- Load the master bundle whenever both params are present ---
  const latestLoad = useRef(0);
  // A save that finishes after the class was changed must not put the last
  // class's rules under this one's name.
  const shownScope = useRef("");
  const loadBundle = useCallback(async () => {
    if (shownScope.current !== `${urlClassId}|${urlYearId}`) return;
    const load = ++latestLoad.current;
    if (!urlClassId || !urlYearId) {
      setBundle(null);
      setBundleLoading(false);
      return;
    }
    setBundleLoading(true);
    try {
      // Main bundle + grade scales (scholastic only) fetched in parallel.
      const [masterRes, gradeScalesRes] = await Promise.all([
        adminFetch(
          `/api/result-masters?class_id=${urlClassId}&academic_year_id=${urlYearId}`
        ),
        adminFetch("/api/grade-scales"),
      ]);
      if (load !== latestLoad.current) return;
      if (!masterRes.ok) {
        const body = await masterRes.json().catch(() => ({}));
        toast.error(body.error ?? "Failed to load result master");
        setBundle({
          master: null,
          subjects: [],
          exam_configs: [],
          grade_scales: [],
        });
        return;
      }
      const masterBody = (await masterRes.json()) as {
        master: ResultMaster | null;
        subjects: ResultMasterSubject[];
        exam_configs: ExamConfigWithType[];
      };
      let gradeScales: GradeScale[] = [];
      if (gradeScalesRes.ok) {
        const gsBody = (await gradeScalesRes.json()) as { data: GradeScale[] };
        gradeScales = (gsBody.data ?? []).filter(
          (s) => s.scope === "scholastic"
        );
      }
      if (load !== latestLoad.current) return;
      setBundle({
        master: masterBody.master,
        subjects: masterBody.subjects ?? [],
        exam_configs: masterBody.exam_configs ?? [],
        grade_scales: gradeScales,
      });
    } finally {
      if (load === latestLoad.current) setBundleLoading(false);
    }
  }, [urlClassId, urlYearId]);

  useEffect(() => {
    shownScope.current = `${urlClassId}|${urlYearId}`;
    loadBundle();
  }, [loadBundle, urlClassId, urlYearId]);

  const handleCreateMaster = async () => {
    if (!urlClassId || !urlYearId) return;
    setCreating(true);
    try {
      const res = await adminFetch("/api/result-masters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          class_id: urlClassId,
          academic_year_id: urlYearId,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        toast.error(body.error ?? "Failed to create result master");
        return;
      }
      toast.success("Result master created");
      await loadBundle();
      setActiveTab("basic");
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async () => {
    if (!bundle?.master) return;
    const res = await adminDelete(
      `/api/result-masters/${bundle.master.id}`,
      {}
    );
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      toast.error(body.error ?? "Failed to delete result master");
      return;
    }
    toast.success("Result master deleted");
    setDeleteOpen(false);
    await loadBundle();
  };

  // --- Derived labels ---
  const selectedClassLabel = selectedClass ? formatClassName(selectedClass) : "";
  const yearLabel = session.session?.name ?? "";

  return (
    <div className="space-y-6">
      <ExamPageHeader
        title="Result Master"
        description="The rules behind each class's report card: pass marks, subjects, and how much each exam counts."
        actions={
          bundle?.master && (
            <Button
              variant="outline"
              className="text-red-600 dark:text-red-400 border-red-200 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950/30"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Delete Master
            </Button>
          )
        }
      />
      <ExamScopeBar />

      {/* Body */}
      {!urlClassId || !urlYearId ? (
        <PickFirst>
          {scopeLoading ? "Loading…" : "Pick a class to set its result rules."}
        </PickFirst>
      ) : (
        <SkeletonHandoff loading={bundleLoading} skeleton={<MasterBones />}>
          {() =>
            !bundle?.master ? (
              <Card className="bg-white dark:bg-card rounded-2xl">
                <CardContent className="py-10 text-center space-y-4">
                  <div>
                    <h3 className="font-heading text-lg font-semibold text-navy-900 dark:text-white">
                      No result master configured
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                      {selectedClassLabel
                        ? `for ${selectedClassLabel}`
                        : "for this class"}{" "}
                      – {yearLabel}. The report card will fall back to the legacy
                      layout until you create one.
                    </p>
                  </div>
                  <Button
                    onClick={handleCreateMaster}
                    disabled={creating}
                    className="bg-navy-900 text-white hover:bg-navy-900/90"
                  >
                    {creating && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                    Create Result Master
                  </Button>
                </CardContent>
              </Card>
            ) : (
              <Tabs
                value={activeTab}
                // Only the open tab is mounted, so switching drops its edits.
                onValueChange={(v) => leaveSafely(() => setActiveTab(v as TabKey))}
              >
                <TabsList>
                  <TabsTrigger value="basic">Basic Rules</TabsTrigger>
                  <TabsTrigger value="subjects">Subjects</TabsTrigger>
                  <TabsTrigger value="advanced">Advanced</TabsTrigger>
                  <TabsTrigger value="preview">Preview</TabsTrigger>
                </TabsList>

                <TabsContent value="basic" className="mt-4">
                  <BasicRulesTab master={bundle.master} onSaved={loadBundle} />
                </TabsContent>

                <TabsContent value="subjects" className="mt-4">
                  <SubjectsTab
                    master={bundle.master}
                    rows={bundle.subjects}
                    classId={urlClassId}
                    onSaved={loadBundle}
                  />
                </TabsContent>

                <TabsContent value="advanced" className="mt-4">
                  <AdvancedTab
                    master={bundle.master}
                    exam_configs={bundle.exam_configs}
                    grade_scales={bundle.grade_scales}
                    onSaved={loadBundle}
                  />
                </TabsContent>

                <TabsContent value="preview" className="mt-4">
                  <PreviewTab
                    resultMaster={bundle.master}
                    subjects={bundle.subjects}
                    classId={urlClassId}
                    academicYearId={urlYearId}
                    classLabel={selectedClassLabel}
                    yearLabel={yearLabel}
                  />
                </TabsContent>
              </Tabs>
            )
          }
        </SkeletonHandoff>
      )}

      {/* Delete confirmation */}
      {deleteOpen && bundle?.master && (
        <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-500" />
                Delete result master?
              </DialogTitle>
              <DialogDescription>
                This will delete the result master for {selectedClassLabel} (
                {yearLabel}) and unlink all configured subjects. Report cards
                for this class will fall back to the legacy layout.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeleteOpen(false)}>
                Cancel
              </Button>
              <HoldButton onConfirm={handleDelete}>
                Delete
              </HoldButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function MasterBones() {
  return (
    <div className="space-y-6">
      <Bone className="h-9 w-80 max-w-full rounded-lg" />
      <Card className="bg-white dark:bg-card rounded-2xl">
        <CardContent className="space-y-6">
          <Bone className="h-5 w-28" />
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <FieldBones />
            <FieldBones />
            <FieldBones />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
