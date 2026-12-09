import { createHash, timingSafeEqual } from "node:crypto";
import { Controller, Headers, HttpCode, Injectable, Module, NotFoundException, Param, Post, UnauthorizedException } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { Public } from "../common/auth/decorators";
import { PrismaService } from "../common/prisma/prisma.service";
import { env } from "../config/env";
import { NotificationsService } from "../core/notifications/notifications.service";
import { CompanyModule } from "../company/company.module";
import { DocumentsService } from "../company/documents.controller";

const DAY = 86_400_000;
/** Dubai date (YYYY-MM-DD) for a moment in time. */
const dubaiDate = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(at);

/**
 * Reminds Accounts (and the Manager) to deposit post-dated cheques that fall due within the
 * next few days. Each cheque is reminded at most once per Dubai calendar day, so the worker
 * may run this as often as it likes.
 */
@Injectable()
export class PdcRemindersService {
  static readonly DAYS_AHEAD = 3;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async run(now: Date = new Date()) {
    const today = dubaiDate(now);
    const startOfDay = new Date(`${today}T00:00:00+04:00`);
    const until = new Date(`${dubaiDate(new Date(now.getTime() + PdcRemindersService.DAYS_AHEAD * DAY))}T00:00:00Z`);
    const cheques = await this.prisma.postDatedCheque.findMany({
      where: { direction: "RECEIVED", status: "RECEIVED", chequeDate: { lte: until } },
      include: { customer: { select: { companyName: true } } },
      orderBy: { chequeDate: "asc" },
    });
    const recipients = await this.prisma.user.findMany({
      where: { type: "STAFF", status: "ACTIVE", OR: [{ isSignatory: true }, { role: { key: "ACCOUNTANT" } }] },
      select: { id: true },
    });

    const reminded: { chequeId: string; chequeNo: string; chequeDate: string }[] = [];
    for (const c of cheques) {
      const link = `/finance/pdcs?cheque=${c.id}`;
      const date = c.chequeDate.toISOString().slice(0, 10);
      const already = await this.prisma.notification.findFirst({ where: { link, createdAt: { gte: startOfDay } } });
      if (already) continue;
      const when = date < today ? `was due on ${date}` : date === today ? "is due today" : `is due on ${date}`;
      const body = `Cheque ${c.chequeNo} (${c.bankName}) from ${c.customer?.companyName ?? "a customer"} for AED ${c.amount.toFixed(2)} ${when}. Deposit it at the bank.`;
      await this.prisma.$transaction(async (tx) => {
        for (const u of recipients) {
          await this.notifications.notify({ userId: u.id, title: "Cheque to deposit", body, link, channels: ["IN_APP", "EMAIL"] }, tx);
        }
      });
      reminded.push({ chequeId: c.id, chequeNo: c.chequeNo, chequeDate: date });
    }
    return { checked: cheques.length, reminded };
  }
}

/**
 * Scheduled jobs, called by the worker (apps/worker) on the private network.
 *
 * The worker proves who it is with the shared WORKER_TOKEN (header `X-Worker-Token`), so
 * no staff login or password is needed for it. Without WORKER_TOKEN set, these routes do
 * not exist. nginx never exposes /api/v1/internal to the internet.
 */
@Controller("internal/jobs")
export class JobsController {
  constructor(
    private readonly documents: DocumentsService,
    private readonly pdcs: PdcRemindersService,
  ) {}

  @Public()
  @SkipThrottle()
  @Post(":name")
  @HttpCode(200)
  async run(@Param("name") name: string, @Headers("x-worker-token") token?: string) {
    const expected = env().WORKER_TOKEN;
    if (!expected) throw new NotFoundException();
    if (!token || !sameSecret(token, expected)) throw new UnauthorizedException("Wrong worker token");
    const started = Date.now();
    let result: unknown;
    switch (name) {
      case "document-expiry-alerts":
        result = await this.documents.runExpiryAlerts();
        break;
      case "pdc-reminders":
        result = await this.pdcs.run();
        break;
      default:
        throw new NotFoundException(`Unknown job ${name}`);
    }
    return { job: name, ms: Date.now() - started, result };
  }
}

/** Compare two secrets in constant time (hashing first makes the lengths equal). */
function sameSecret(a: string, b: string) {
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(a), h(b));
}

@Module({
  imports: [CompanyModule],
  controllers: [JobsController],
  providers: [PdcRemindersService],
})
export class JobsModule {}
