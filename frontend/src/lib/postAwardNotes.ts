import type { PostAwardItem } from "@/lib/postAward";

type Note = Omit<PostAwardItem, "key">;

export const POST_AWARD_NOTES: Record<string, Note[]> = {
  "EX-2026-003": [
    { kind: "duplicate", title: "같은 해에 이 장학금을 두 번 받을 수 없어요", evidence: "당해연도 내 동일인 중복 지급 불가", file: "EX-2026-003_notice.pdf", page: 1 },
  ],
  "EX-2026-005": [
    { kind: "duplicate", title: "인제군장학회 장학금과는 함께 받을 수 없어요", detail: "그 밖의 장학금은 괜찮아요.", evidence: "타 장학금과의 중복지급이 가능하나, (재)인제군장학회 장학금과 중복지원은 불가함", file: "EX-2026-005_notice.pdf", page: 3 },
    { kind: "leave", title: "휴학하거나 자퇴하면 지급이 끊길 수 있어요", detail: "다음 신청도 제한될 수 있어요.", evidence: "재학 중 휴학 또는 자퇴를 하거나, 복학생 자격으로 장학금을 받았으나 복학하지 아니한 경우처럼 부정한 방법으로 장학금을 취득한 사실이 적발될 시 지급중단", file: "EX-2026-005_notice.pdf", page: 3 },
  ],
  "EX-2026-006": [
    { kind: "duplicate", title: "인제군장학회 장학금과는 함께 받을 수 없어요", detail: "그 밖의 장학금은 괜찮아요.", evidence: "타 장학금과의 중복지급이 가능하나, (재)인제군장학회 장학금과 중복지원은 불가함.", file: "EX-2026-006_notice.pdf", page: 3 },
    { kind: "leave", title: "휴학하거나 자퇴하면 지급이 끊길 수 있어요", detail: "다음 신청도 제한될 수 있어요.", evidence: "재학 중 휴학 또는 자퇴를 하거나, 복학생 자격으로 장학금을 받았으나 복학하지 아니한 경우처럼 부정한 방법으로 장학금을 취득한 사실이 적발될 시 지급중단", file: "EX-2026-006_notice.pdf", page: 3 },
  ],
  "EX-2026-007": [],
  "EX-2026-008": [
    { kind: "duplicate", title: "다른 학자금을 받으면 그만큼 빼고 지원돼요", detail: "1회성 상금이나 지원금은 빼지 않아요. 중복으로 받으면 돌려줘야 해요.", evidence: "등록금은 다음 각 호에 따른 지원 금액을 공제한 후 지원한다.", file: "EX-2026-008_notice_1.pdf", page: 1 },
    { kind: "leave", title: "휴학하려면 제천시에 미리 알려야 해요", detail: "군 입대나 건강 문제로 휴학할 때예요.", evidence: "등록금을 지원받은 사람이 군 입대, 건강 등의 사유로 휴학할 때에는 미리 그 휴학 예정기간을 시장에게 통지하여야 한다.", file: "EX-2026-008_notice_1.pdf", page: 1 },
  ],
  "EX-2026-009": [
    { kind: "duplicate", title: "다른 학자금과 겹치면 돌려줘야 해요", detail: "신청한 뒤 전액 장학금을 받으면 지원에서 빠지고, 일부만 받으면 그만큼 빼고 지원돼요.", evidence: "등록금 지원사업과 중복되는 학자금을 지원받은 경우", file: "EX-2026-009_notice_1.pdf", page: 3 },
    { kind: "leave", title: "자퇴하거나 퇴학하면 바로 알려야 해요", detail: "지원받은 등록금은 돌려줘야 해요.", evidence: "해당 학기 재학 중 자퇴 또는 퇴학 등의 사유로 학업 중지 시 즉시 통보해야 함.", file: "EX-2026-009_notice_1.pdf", page: 6 },
  ],
  "EX-2026-010": [
    { kind: "activity", title: "장학증서 수여식에 참석해야 해요", detail: "2027년 2월 마지막 주 예정이에요.", evidence: "장학증서 수여식 참석: 2027년 2월 마지막 주 예정", file: "EX-2026-010_notice.pdf", page: 2 },
    { kind: "activity", title: "재단 행사에 참여해야 해요", detail: "1년에 1~2번 열려요.", evidence: "재단에서 주관하는 행사에 참여(연 1〜2회 진행 예정, 상세 일정은 추후 안내)", file: "EX-2026-010_notice.pdf", page: 2 },
    { kind: "activity", title: "지역사회 공헌 활동에 참여해야 해요", detail: "행사 재능기부나 대학생 멘토링 등이에요.", evidence: "행사 재능기부, 대학생 멘토링 등 지역사회 공헌 활동 필수 참여", file: "EX-2026-010_notice.pdf", page: 2 },
    { kind: "report", title: "사용 증빙과 성과보고서를 연 2회 내야 해요", detail: "2027년 8월과 2028년 2월에 내요. 안 내면 지원에서 빠져요.", evidence: "연 2회 장학금 사용 증빙서류 및 재능계발 성과보고서 제출", file: "EX-2026-010_notice.pdf", page: 2 },
    { kind: "duplicate", title: "재능 관련 다른 장학금은 함께 받을 수 없어요", detail: "받으면 자격이 정지되고 장학금을 모두 돌려줘야 해요.", evidence: "장학생에 선발된 경우 또는 재능 관련 타 장학금 수혜자는 장학생 자격이 정지되며, 지급된 장학금 전액 반환하여야 함", file: "EX-2026-010_guide.pdf", page: 5 },
  ],
  "EX-2026-012": [
    { kind: "activity", title: "겨울·여름 청년마음훈련에 참여해야 해요", detail: "1월과 7월에 4박 5일씩이고, 훈련비는 일부만 지원돼요.", evidence: "최종 합격자는 2027 겨울청년마음훈련을 시작으로, 안내된 활동내용에 성실히 참여해야 합니다.", file: "EX-2026-012_guide.pdf", page: 1 },
    { kind: "activity", title: "독서모임과 마음공부에 2주마다 참여해야 해요", evidence: "장학생 독서모임 및 마음공부 : 격주(2주에 1번) 정기적으로 진행되며", file: "EX-2026-012_guide.pdf", page: 1 },
    { kind: "activity", title: "청년법회에 월 1회 이상 참석해야 해요", detail: "매주 일요일 오후 4시에 원불교 강남교당에서 열려요.", evidence: "청년법회 참석 : 매주 일요일 오후 4시, 원불교 강남교당에서 진행되는 청년법회에 월 1회 이상 참석합니다.", file: "EX-2026-012_guide.pdf", page: 1 },
  ],
  "EX-2026-013": [
    { kind: "activity", title: "수여식과 재단 행사에 참석해야 해요", detail: "수여식에 빠지면 선발이 취소되고, 다른 행사에 빠져도 불이익이 있을 수 있어요.", evidence: "증서수여식, 워크샵, 하계행사 등 재단 행사에 필수 참석해야 하며, 불참시 불이익을 당할수도 있음. ★선발학기 장학생은 증서수여식 불참시 선발취소★ 됨.", file: "EX-2026-013_notice.pdf", page: 2 },
    { kind: "grade", title: "매 학기 성적 심사를 통과해야 계속 받아요", detail: "매 학기 성적표를 내야 해요.", evidence: "매학기 성적 및 결격사유 등을 심사하여 계속 지원여부 결정", file: "EX-2026-013_notice.pdf", page: 1 },
    { kind: "report", title: "매 학기 학업보조금 사용계획서를 내야 해요", detail: "다른 용도로는 쓸 수 없어요.", evidence: "장학금을 본래 목적 외 용도로 사용할 수 없음. 매학기 학업보조금 사용계획서 제출.", file: "EX-2026-013_notice.pdf", page: 2 },
    { kind: "leave", title: "휴학은 최대 1년까지만 할 수 있어요", detail: "학교나 전공은 바꿀 수 없어요.", evidence: "휴학은 최대 1년까지 허용.", file: "EX-2026-013_notice.pdf", page: 2 },
    { kind: "duplicate", title: "다른 재단 장학금은 함께 받을 수 없어요", detail: "국가·교내 장학금은 괜찮아요. 등록금 지원은 실제 등록금까지만 받을 수 있어요.", evidence: "당 재단 장학금 수혜기간 동안 타 재단의 장학금(학업보조금 포함)을 중복 수혜 할 수 없음.", file: "EX-2026-013_notice.pdf", page: 2 },
  ],
  "EX-2026-014": [],
  "EX-2026-016": [],
  "EX-2026-017": [],
  "EX-2026-018": [
    { kind: "duplicate", title: "다른 장학금은 함께 받을 수 없어요", detail: "국가장학금도 안 돼요. 장학금은 학비 안에서만 받을 수 있어요.", evidence: "본 장학금 수여일을 기준으로 선정 수혜자가 국가장학금을 포함한 다른 장학혜택을 받는 이중 수혜자일 경우, 본 장학금 지원 대상에서 제외하며, 장학금은 학비 내에서만 지급됨", file: "EX-2026-018_notice_1.pdf", page: 1 },
  ],
  "EX-2026-019": [
    { kind: "duplicate", title: "다른 재단 장학금은 함께 받을 수 없어요", detail: "국가·교내 장학금은 괜찮아요. 어기면 장학금을 돌려줘야 해요.", evidence: "타 장학금과 중복 수혜 불가(단, 한국장학재단의 국가장학금 및 교내장학금(성적우수 등)은 중복 수혜 가능)", file: "EX-2026-019_notice.pdf", page: 2 },
    { kind: "grade", title: "직전 2개 학기 평균 3.0 이상을 유지해야 해요", detail: "재학 중인 정규학기에만 지원돼요.", evidence: "직전 2개 학기 성적 3.0/4.5 이상 충족 시 졸업시까지 장학금 계속 지원", file: "EX-2026-019_notice.pdf", page: 2 },
    { kind: "leave", title: "선발 후 1년 안에는 휴학할 수 없어요", detail: "휴학하면 지원이 끊기고, 학기 중이면 그 학기 장학금도 돌려줘야 해요.", evidence: "장학생 최종 선발 이후 1년 이내에 휴학이 확인되는 경우 장학금 지원 중단", file: "EX-2026-019_notice.pdf", page: 2 },
    { kind: "leave", title: "선발된 뒤 편입하면 자격을 잃어요", detail: "전과나 복수전공은 괜찮아요.", evidence: "선발 후 편입하는 경우 장학생 자격이 상실됩니다.", file: "EX-2026-019_guide_2.pdf", page: 1 },
  ],
  "EX-2026-020": [
    { kind: "activity", title: "OT, 팀별 활동, MT, 연말모임에 참석해야 해요", evidence: "선정 이후 활동(OT, 팀별 활동, MT, 연말모임 등)에 적극적으로 참여해야 합니다.", file: "EX-2026-020_notice.pdf", page: 5 },
  ],
  "EX-2026-021": [
    { kind: "grade", title: "직전 학기에 12학점 이상 들어야 계속 받아요", detail: "자기계발 성취도도 함께 봐요.", evidence: "선발장학생은 직전학기 12학점 이상 수강 및 자기계발 성취도 만족 시 졸업까지 장학혜택이 주어집니다.", file: "EX-2026-021_guide.pdf", page: 1 },
    { kind: "activity", title: "2027년 2월 25일 증서수여식에 참석해야 해요", detail: "불참하거나 장학금 수혜증명서를 안 내면 선정이 취소될 수 있어요.", evidence: "장학생 합격자는 수여식에 불참 및 장학금 수혜증명서 미제출 시 장학생 선정이 취소될 수 있습니다.", file: "EX-2026-021_guide.pdf", page: 1 },
    { kind: "duplicate", title: "다른 학업장려금은 함께 받을 수 없어요", detail: "국가·교내 장학금과 등록금 장학금은 괜찮아요.", evidence: "학업장려금성 장학금 중복수혜 불가", file: "EX-2026-021_guide.pdf", page: 1 },
  ],
  "EX-2026-023": [
    { kind: "grade", title: "학기 평균 B+ 이상이어야 다음 학기에도 받아요", detail: "학기 성적을 위원회에 내야 해요.", evidence: "다음 학기에도 연속으로 장학금을 수혜받기 위해서는 해당 학기 학점 평균이 B+ 이상인 경우를 원칙으로 하며", file: "EX-2026-023_guide.pdf", page: 2 },
    { kind: "duplicate", title: "선발된 뒤 교외 장학금을 받으면 지급이 끊겨요", detail: "성적 우수로 받은 교내 장학금은 괜찮아요.", evidence: "학업 성적 우수로 지급받은 교내 장학금 외의 교외 장학금을 지급받은 경우", file: "EX-2026-023_guide.pdf", page: 3 },
  ],
  "EX-2026-024": [
    { kind: "duplicate", title: "등록금 유형은 다른 장학금과 함께 받을 수 없어요", detail: "받은 장학금이 등록금보다 적으면 차액만큼 받을 수 있어요. 생활비 유형은 괜찮아요.", evidence: "유형 Ⅰ(등록금): 중복 수혜 불가 (단, 타 장학금 액수가 등록금에 미달 시 차액 범위 내 지급 가능)", file: "EX-2026-024_notice.pdf", page: 1 },
  ],
  "EX-2026-025": [],
  "EX-2026-026": [
    { kind: "duplicate", title: "고른 유형에 따라 함께 받을 수 있는 장학금이 달라요", detail: "성적우수는 국가장학금까지 모두 안 돼요. 학업장려는 국가·교내 장학금만 괜찮아요.", evidence: "관정성적우수장학금: 타장학금 중복수혜불가(국가장학금 포함)", file: "EX-2026-026_notice.pdf", page: 1 },
  ],
  "IN-2026-002": [],
  "IN-2026-003": [],
  "IN-2026-004": [
    { kind: "leave", title: "2027년 2월 28일까지 휴학하면 장학금을 돌려줘야 해요", detail: "제적돼도 장학금을 모두 돌려줘야 해요.", evidence: "2026학년도 2학기(~2027.02.28)까지 휴학, 제적시 장학금 지급대상에서 제외되며 당해학기 수혜장학금 전액은 반환됩니다.", file: "IN-2026-004_notice.pdf", page: 1 },
  ],
};
