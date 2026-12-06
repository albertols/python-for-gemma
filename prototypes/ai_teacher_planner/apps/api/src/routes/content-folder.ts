import { createRoute, z } from "@hono/zod-openapi";
import { ApiError } from "../errors.ts";
import type { ResourceGateway } from "../gateway/resource-gateway.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import {
  acceptSuggestions,
  type ContentIndex,
  contentTypeOf,
  courseFolders,
  fileById,
  lessonFiles,
  linkFolder,
} from "../usecases/content-folder.ts";
import { attachmentHeader } from "./lesson-notes.ts";
import { guard } from "./require-access.ts";
import { createRouter } from "./router.ts";
import { errorResponse } from "./schemas.ts";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});

const contentFile = z.object({
  id: z.string(),
  name: z.string(),
  size: z.number().int(),
  modifiedAt: z.string(),
});
const courseView = z.object({
  courseId: z.string(),
  pack: z.enum(["locked", "none"]),
  folders: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      code: z.string().nullable(),
    }),
  ),
  chapters: z.array(
    z.object({
      id: z.string(),
      number: z.string(),
      title: z.string(),
      matchedBy: z.enum(["number", "link"]).nullable(),
      matchedFolderIds: z.array(z.string()),
      linkedFolderIds: z.array(z.string()),
      linkMissing: z.boolean(),
      files: z.number().int(),
      suggestedFolderIds: z.array(z.string()),
    }),
  ),
});

const lessonsRoute = createRoute({
  method: "get",
  path: "/api/content-folder/lessons",
  ...guard("lesson-plans", "view"),
  responses: {
    200: {
      description:
        "For each group and scheme item with files: the presentations of its chapters' content folders (matched by sub-topic code, or by her link). Names, sizes and dates only; no paths. Never sent to a model, never exported",
      content: json(
        z.object({
          items: z.array(
            z.object({
              groupId: z.string(),
              itemId: z.string(),
              files: z.array(contentFile),
            }),
          ),
        }),
      ),
    },
  },
});
const openRoute = createRoute({
  method: "get",
  path: "/api/content-folder/files/{id}",
  ...guard("lesson-plans", "view"),
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      description:
        "Open: the file, read through ResourceGateway, as an attachment with its content type and nosniff",
      content: { "application/octet-stream": { schema: z.string() } },
    },
    404: errorResponse(
      "Not a file of the index, or the gateway refused it (outside the allowlist, missing, too big)",
    ),
  },
});
const courseRoute = createRoute({
  method: "get",
  path: "/api/content-folder/courses/{courseId}",
  ...guard("lesson-plans", "view"),
  request: { params: z.object({ courseId: z.string() }) },
  responses: {
    200: {
      description:
        "The course's content folders and each chapter of its locked pack with where its files come from",
      content: json(courseView),
    },
    404: errorResponse("There is no such course"),
  },
});
const linkRoute = createRoute({
  method: "put",
  path: "/api/content-folder/courses/{courseId}/links",
  ...guard("lesson-plans", "edit"),
  request: {
    params: z.object({ courseId: z.string() }),
    body: {
      content: json(
        z.object({
          chapterId: z.string().min(1),
          folderId: z.string().min(1).nullable(),
        }),
      ),
      required: true,
    },
  },
  responses: {
    200: {
      description:
        "Link a content folder to a chapter as its only folder (replacing every link it had; it wins over the folders matched by number), or remove its links with null. Not a plan change",
      content: json(courseView),
    },
    404: errorResponse("No such course, chapter or folder"),
    409: errorResponse("The course's pack is not locked"),
    422: errorResponse("The folder belongs to another board"),
  },
});

const acceptRoute = createRoute({
  method: "post",
  path: "/api/content-folder/courses/{courseId}/suggestions/accept",
  ...guard("lesson-plans", "edit"),
  request: {
    params: z.object({ courseId: z.string() }),
    body: {
      content: json(
        z.object({
          chapterIds: z.array(z.string().min(1)).min(1),
          /** One of the chapter's suggested folders (with one chapter); without it, all of them. */
          folderId: z.string().min(1).optional(),
        }),
      ),
      required: true,
    },
  },
  responses: {
    200: {
      description:
        "She accepts suggested folders: all of each chapter's (a chapter's Accept, or Accept all), or one named by folderId for one chapter. Each becomes one more link of its chapter. The suggestions are worked out again on the server",
      content: json(courseView),
    },
    404: errorResponse("No such course or chapter"),
    409: errorResponse("The course's pack is not locked"),
    422: errorResponse(
      "A chapter has no suggested folder, or the folder is not one of its suggestions; nothing was linked",
    ),
  },
});

export function contentFolderRoutes(deps: {
  repos: Repos;
  packs: PackStore;
  gateway: ResourceGateway;
  contentIndex: ContentIndex;
  now: () => Date;
}) {
  const { repos, packs, gateway, contentIndex, now } = deps;
  return createRouter()
    .openapi(lessonsRoute, async (c) =>
      c.json(
        { items: lessonFiles(repos, packs, await contentIndex.index()) },
        200,
      ),
    )
    .openapi(openRoute, async (c) => {
      const file = fileById(
        await contentIndex.index(),
        c.req.valid("param").id,
      );
      // The gateway checks the allowlist again, on the path and on the real path.
      const bytes = await gateway.read(file.path).catch(() => {
        throw new ApiError(
          404,
          "not-found",
          "That file could not be opened from your content folder.",
        );
      });
      return c.body(bytes as Uint8Array<ArrayBuffer>, 200, {
        "content-type": contentTypeOf(file.name),
        "content-length": String(bytes.length),
        "content-disposition": attachmentHeader(file.name),
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        "cache-control": "no-store",
      }) as never;
    })
    .openapi(courseRoute, async (c) =>
      c.json(
        courseFolders(
          repos,
          packs,
          await contentIndex.index(),
          c.req.valid("param").courseId,
        ),
        200,
      ),
    )
    .openapi(acceptRoute, async (c) => {
      const { courseId } = c.req.valid("param");
      const index = await contentIndex.index();
      const { chapterIds, folderId } = c.req.valid("json");
      acceptSuggestions(repos, packs, index, {
        courseId,
        chapterIds,
        ...(folderId === undefined ? {} : { folderId }),
        now: now(),
      });
      return c.json(courseFolders(repos, packs, index, courseId), 200);
    })
    .openapi(linkRoute, async (c) => {
      const { courseId } = c.req.valid("param");
      const { chapterId, folderId } = c.req.valid("json");
      const index = await contentIndex.index();
      linkFolder(repos, packs, index, {
        courseId,
        chapterId,
        folderId,
        now: now(),
      });
      return c.json(courseFolders(repos, packs, index, courseId), 200);
    });
}
