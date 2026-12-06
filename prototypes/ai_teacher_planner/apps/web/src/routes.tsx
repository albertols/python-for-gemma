import { Route, Routes } from "react-router";
import { AppShell } from "./components/AppShell.tsx";
import { AssessmentsScreen } from "./screens/assessments/AssessmentsScreen.tsx";
import { AuditScreen } from "./screens/audit/AuditScreen.tsx";
import { BoardScreen } from "./screens/board/BoardScreen.tsx";
import {
  CoverageCourses,
  CoverageScreen,
} from "./screens/coverage/CoverageScreen.tsx";
import { HlCourses, HlHelperScreen } from "./screens/hl/HlHelperScreen.tsx";
import { ParityCourses, ParityScreen } from "./screens/parity/ParityScreen.tsx";
import { SchemeCourses, SchemeScreen } from "./screens/scheme/SchemeScreen.tsx";
import { NotFoundScreen } from "./screens/screens.tsx";
import { HlMapReview } from "./screens/setup/HlMapReview.tsx";
import { PackReview } from "./screens/setup/PackReview.tsx";
import { PacksScreen } from "./screens/setup/PacksCard.tsx";
import {
  SetupScreen,
  SetupSectionScreen,
} from "./screens/setup/SetupScreen.tsx";
import { SETUP_SECTIONS } from "./screens/setup/SetupSections.tsx";
import { TodayScreen } from "./screens/today/TodayScreen.tsx";

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<TodayScreen />} />
        <Route path="board" element={<BoardScreen />} />
        <Route path="audit" element={<AuditScreen />} />
        <Route path="scheme" element={<SchemeCourses />} />
        <Route path="scheme/:courseId" element={<SchemeScreen />} />
        <Route path="parity" element={<ParityCourses />} />
        <Route path="parity/:courseId" element={<ParityScreen />} />
        <Route path="coverage" element={<CoverageCourses />} />
        <Route path="coverage/:courseId" element={<CoverageScreen />} />
        <Route path="assessments" element={<AssessmentsScreen />} />
        <Route path="hl" element={<HlCourses />} />
        <Route path="hl/:courseId" element={<HlHelperScreen />} />
        <Route path="setup" element={<SetupScreen />} />
        {SETUP_SECTIONS.map((s) => (
          <Route
            key={s.slug}
            path={`setup/${s.slug}`}
            element={<SetupSectionScreen section={s.slug} />}
          />
        ))}
        <Route path="setup/courses" element={<PacksScreen />} />
        <Route path="setup/courses/:courseId/pack" element={<PackReview />} />
        <Route
          path="setup/courses/:courseId/hl-map"
          element={<HlMapReview />}
        />
        <Route path="*" element={<NotFoundScreen />} />
      </Route>
    </Routes>
  );
}
