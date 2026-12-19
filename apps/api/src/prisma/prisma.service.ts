import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { createTenantAwarePrismaProxy } from "./tenant-aware-prisma.proxy";

/**
 * Optional defaults for interactive transactions that don't pass their own `timeout` /
 * `maxWait`. Unset keeps Prisma's own defaults (5 s timeout, 2 s wait), so the API is
 * unchanged. Set them for jobs far from the database, such as the "Seed test server"
 * workflow: a GitHub runner talks to the Singapore test database across an ocean, and a
 * checkout's round trips alone outlast five seconds.
 */
export function transactionDefaults(
  configService: ConfigService,
): { timeout?: number; maxWait?: number } | undefined {
  const read = (key: string): number | undefined => {
    const raw = configService.get<string>(key);
    if (raw === undefined || raw === "") return undefined;
    const value = Number(raw);
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`${key} must be a whole number of milliseconds above 0.`);
    }
    return value;
  };
  const timeout = read("PRISMA_TRANSACTION_TIMEOUT_MS");
  const maxWait = read("PRISMA_TRANSACTION_MAX_WAIT_MS");
  if (timeout === undefined && maxWait === undefined) return undefined;
  return {
    ...(timeout !== undefined ? { timeout } : {}),
    ...(maxWait !== undefined ? { maxWait } : {}),
  };
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor(configService: ConfigService) {
    const connectionString = configService.getOrThrow<string>("DATABASE_URL");
    const adapter = new PrismaPg({ connectionString });
    const transactionOptions = transactionDefaults(configService);
    super({ adapter, ...(transactionOptions ? { transactionOptions } : {}) });
    return createTenantAwarePrismaProxy(this);
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
