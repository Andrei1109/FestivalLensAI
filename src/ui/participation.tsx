"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Feedback, Frame, Masthead, Protected, Status } from "./base";
import { mutation } from "./http";
import type { PageData } from "./http";
import { useSession } from "./session";

interface Submission {
  submissionId: string;
  challengeId: string;
  processingStatus: string;
  validationStatus: string;
  rewardStatus: string;
  reasonCodes: string[];
  sponsorPhotoAccess: boolean;
  rules: { ruleId: string; type: string; result: string }[];
}
interface Reward {
  allocationId: string;
  status: string;
  code: string | null;
  reward: { title: string; description: string | null; redemptionLocation: string | null };
  challenge: { title: string | null; brandName: string | null };
}

function SubmissionScreen({ id }: { id?: string }) {
  const { call, identity } = useSession();
  const [error, setError] = useState<unknown>(null);
  const list = useQuery({
    queryKey: ["submissions", identity],
    queryFn: () => call<PageData<Submission>>("/me/submissions"),
    enabled: !id,
  });
  const detail = useQuery({
    queryKey: ["submission", identity, id],
    queryFn: () => call<Submission>(`/submissions/${id ?? ""}`),
    enabled: Boolean(id),
    refetchInterval: (query) =>
      query.state.data &&
      ["AWAITING_UPLOAD", "QUEUED", "PROCESSING"].includes(query.state.data.processingStatus)
        ? 2000
        : query.state.data?.validationStatus === "MANUAL_REVIEW"
          ? 15000
          : false,
  });
  const item = detail.data;
  return (
    <>
      <Masthead>{id ? "Submission status" : "My submissions"}</Masthead>
      <Feedback error={detail.error ?? list.error ?? error}>
        {(id ? detail : list).isPending ? "Loading…" : null}
      </Feedback>
      {item && (
        <article className="panel stack">
          <div className="actions">
            <Status value={item.processingStatus} />
            <Status value={item.validationStatus} />
            <Status value={item.rewardStatus} />
          </div>
          {item.reasonCodes.map((reason) => (
            <p key={reason}>{reason.replaceAll("_", " ").toLowerCase()}</p>
          ))}
          {item.rules.length > 0 && (
            <ul>
              {item.rules.map((rule) => (
                <li key={rule.ruleId}>
                  {rule.type.replaceAll("_", " ")} · {rule.result}
                </li>
              ))}
            </ul>
          )}
          {item.sponsorPhotoAccess && (
            <button
              className="button outline"
              onClick={() => {
                if (confirm("Revoke brand access to the photo?"))
                  void call(`/submissions/${item.submissionId}/sponsor-access`, mutation("DELETE"))
                    .then(() => detail.refetch())
                    .catch(setError);
              }}
            >
              Revoke brand access
            </button>
          )}
          <Link className="button" href="/account/rewards">
            Vezi recompensele
          </Link>
        </article>
      )}
      {!id && (
        <div className="rows">
          {list.data?.items.map((row) => (
            <Link className="row" key={row.submissionId} href={`/account/submissions/${row.submissionId}`}>
              <span>Participare</span>
              <Status value={row.validationStatus} />
              <Status value={row.rewardStatus} />
            </Link>
          ))}
          {list.data?.items.length === 0 && <Feedback>You have no submissions yet.</Feedback>}
        </div>
      )}
    </>
  );
}
function RewardScreen() {
  const { identity, call } = useSession();
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState<unknown>(null);
  const rewards = useQuery({
    queryKey: ["rewards", identity],
    queryFn: () => call<PageData<Reward>>("/me/rewards"),
  });
  return (
    <>
      <Masthead>Rewards</Masthead>
      <Feedback error={rewards.error ?? error}>
        {feedback || (rewards.isPending ? "Loading…" : null)}
      </Feedback>
      <div className="grid">
        {rewards.data?.items.map((item) => (
          <article className="reward-ticket" key={item.allocationId}>
            <p className="eyebrow">{item.challenge.brandName}</p>
            <h2>{item.reward.title}</h2>
            <Status value={item.status} />
            <p>{item.reward.description}</p>
            <p>{item.reward.redemptionLocation}</p>
            {item.code && (
              <>
                <p className="code">{item.code}</p>
                <button
                  className="button"
                  onClick={() => {
                    const code = item.code;
                    if (code)
                      void navigator.clipboard
                        .writeText(code)
                        .then(() => {
                          setFeedback("Code copied.");
                        })
                        .catch(setError);
                  }}
                >
                  Copy code
                </button>
              </>
            )}
          </article>
        ))}
      </div>
      {rewards.data?.items.length === 0 && <Feedback>You have no rewards yet.</Feedback>}
    </>
  );
}
export function AccountArea({ area, id }: { area: "rewards" | "submissions"; id?: string }) {
  return (
    <Frame>
      <Protected>{area === "rewards" ? <RewardScreen /> : <SubmissionScreen id={id} />}</Protected>
    </Frame>
  );
}
