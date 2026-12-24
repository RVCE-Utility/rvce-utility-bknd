import User from "@/lib/models/user";
import Request from "@/lib/models/requests";
import Contributors from "@/lib/models/contibutors";
import { sendMail } from "@/lib/sendMail";

export interface ContributionRef {
  contributionId: string;
  requestId?: string;
  documentId?: string;
}

/** Loads an open or request contribution behind one shape. */
export async function loadContribution(ref: ContributionRef) {
  if (ref.requestId) {
    const request = await Request.findById(ref.requestId);
    const document = request?.documents.id(ref.documentId);
    const file = document?.files.id(ref.contributionId);
    if (!file) return null;
    const user = await User.findOne({ email: file.contributedBy });
    const mirror = user?.contribution.find((c: any) => c.fileId === file.fileId);
    return {
      record: file,
      docType: document.type as string, // files don't carry their own type
      email: file.contributedBy as string,
      name: (user?.name || file.contributedBy) as string,
      save: async () => {
        request.status = requestStatus(request.documents);
        if (mirror) {
          mirror.status = file.status;
          mirror.fileName = file.fileName;
          mirror.rejectionComment = file.rejectionComment;
          await user.save();
        }
        await request.save();
      },
    };
  }

  const user = await User.findOne({ "contribution._id": ref.contributionId });
  const contribution = user?.contribution.id(ref.contributionId);
  if (!contribution) return null;
  return {
    record: contribution,
    docType: contribution.docType as string,
    email: user.email as string,
    name: (user.name || user.email) as string,
    save: () => user.save(),
  };
}

export type LoadedContribution = NonNullable<
  Awaited<ReturnType<typeof loadContribution>>
>;

export async function creditContributor(c: LoadedContribution) {
  const resource = { fileId: c.record.fileId, fileType: c.docType };
  const contributor = await Contributors.findOne({ email: c.email });
  if (!contributor) {
    await Contributors.create({
      name: c.name,
      email: c.email,
      resources: [resource],
    });
  } else if (
    !contributor.resources.some((r: any) => r.fileId === resource.fileId)
  ) {
    contributor.resources.push(resource);
    await contributor.save();
  }
}

function requestStatus(documents: any[]): string {
  const every = (status: string) =>
    documents.every((d) => d.files.some((f: any) => f.status === status));
  if (every("approved")) return "completed";
  if (every("reviewing")) return "reviewing";
  return "pending";
}

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ]!,
  );

/** One email per contributor, listing every file in the batch. */
export async function sendDecisionEmail(
  to: { email: string; name: string },
  files: { fileName: string; webViewLink: string }[],
  status: "approved" | "rejected",
  comments: { label: string; text?: string }[],
) {
  const approved = status === "approved";
  const colour = approved ? "#2d4a7a" : "#b91c1c";
  const site = "https://rvce-utility.vercel.app/contributors";
  const title = `Your Contribution Has Been ${approved ? "Accepted" : "Rejected"}`;
  const outcome = approved
    ? "The following files have been approved and added to the resources section."
    : "The following files were not accepted.";
  const closing = approved
    ? "Thank you for your valuable contribution."
    : "If you have questions, please contact the admin.";
  const notes = comments.filter((c) => c.text);

  return sendMail({
    to: to.email,
    subject: `[RVCE Utility] ${title}`,
    text: [
      `Hi ${to.name},`,
      outcome,
      files.map((f) => `- ${f.fileName}: ${f.webViewLink}`).join("\n"),
      ...notes.map((n) => `${n.label}: ${n.text}`),
      `${closing}\n${site}\n— The RVCE Utility Team`,
    ].join("\n\n"),
    html: `
      <div style="font-family: Arial, sans-serif; background: #f9f9f9; padding: 24px; border-radius: 8px; max-width: 600px; margin: auto;">
        <h2 style="color: ${colour};">${title}</h2>
        <p>Hi <strong>${esc(to.name)}</strong>,</p>
        <p>${outcome}</p>
        <ul style="padding-left: 20px;">
          ${files.map((f) => `<li><a href="${esc(f.webViewLink)}">${esc(f.fileName)}</a></li>`).join("")}
        </ul>
        ${notes.map((n) => `<p><b>${n.label}:</b><br/>${esc(n.text!)}</p>`).join("")}
        <p style="margin: 32px 0 16px; text-align: center;">
          <a href="${site}" style="background: ${colour}; color: #fff; padding: 12px 28px; border-radius: 6px; text-decoration: none; font-weight: bold;">Go to RVCE Utility</a>
        </p>
        <p>${closing}<br/>— The RVCE Utility Team</p>
      </div>`,
  });
}
