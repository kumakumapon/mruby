/* Test-only line coverage. The dry compile supplies executable lines, including
 * bodies of methods which are never called. Do not rewrite user source. */
#include <mruby/debug.h>
#include <mruby/internal.h>
#include <mruby/opcode.h>
#include <mruby/proc.h>

static struct {
  const char *path;
  uint8_t *lines;
  uint32_t count;
} coverage[MAX_FILES];
static int coverage_count;

EM_JS(void, send_coverage, (const char *path, const uint8_t *lines, int count), {
  Module.coverage(UTF8ToString(path), HEAPU8.slice(lines, lines + count));
});

static void
record_line(mrb_state *mrb, const mrb_irep *irep, const mrb_code *pc, uint8_t state)
{
  if (*pc == OP_ENTER || *pc == OP_NOP || *pc == OP_STOP) return;
  int32_t line;
  const char *path;
  if (!mrb_debug_get_position(mrb, irep, pc - irep->iseq, &line, &path) || !path || line < 1) return;
  for (int i = 0; i < coverage_count; i++) {
    if (strcmp(path, coverage[i].path) == 0 && (uint32_t)line <= coverage[i].count) {
      coverage[i].lines[line - 1] = state;
      return;
    }
  }
}

static void
cover_instructions(mrb_state *mrb, const mrb_irep *irep)
{
  for (const mrb_code *pc = irep->iseq; pc < irep->iseq + irep->ilen; pc = mrb_decode_insn(pc).next) {
    record_line(mrb, irep, pc, 1);
  }
  for (int i = 0; i < irep->rlen; i++) cover_instructions(mrb, irep->reps[i]);
}

static void
coverage_fetch(mrb_state *mrb, const mrb_irep *irep, const mrb_code *pc, mrb_value *regs)
{
  record_line(mrb, irep, pc, 2);
}

static void
coverage_begin(mrb_state *mrb, const struct source_file *files, int count)
{
  coverage_count = count;
  for (int i = 0; i < count; i++) {
    uint32_t lines = 1;
    for (const char *p = files[i].source; *p; p++) if (*p == '\n') lines++;
    coverage[i].path = files[i].path;
    coverage[i].count = lines;
    coverage[i].lines = (uint8_t*)mrb_calloc(mrb, lines, 1);
  }
}

static void
coverage_end(mrb_state *mrb, int complete)
{
  mrb->code_fetch_hook = NULL;
  for (int i = 0; i < coverage_count; i++) {
    if (complete) send_coverage(coverage[i].path, coverage[i].lines, coverage[i].count);
    mrb_free(mrb, coverage[i].lines);
  }
  coverage_count = 0;
}
