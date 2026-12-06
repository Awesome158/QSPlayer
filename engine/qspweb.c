#include <stdlib.h>
#include <string.h>
#include "qsp_default.h"
#define EXPORT(n) __attribute__((export_name(n)))
#define IMPORT(n) __attribute__((import_module("qsp_host"), import_name(n)))
IMPORT("debug") extern void h_debug(const QSP_CHAR *s, int len);
IMPORT("is_playing") extern int h_is_playing(const QSP_CHAR *s, int len);
IMPORT("play") extern void h_play(const QSP_CHAR *s, int len, int vol);
IMPORT("close_file") extern void h_close(const QSP_CHAR *s, int len);
IMPORT("show_image") extern void h_show_image(const QSP_CHAR *s, int len);
IMPORT("show_window") extern void h_show_window(int type, int show);
IMPORT("show_menu") extern int h_show_menu(const QSPListItem *items, int count);
IMPORT("msg") extern void h_msg(const QSP_CHAR *s, int len);
IMPORT("refresh") extern void h_refresh(int forced, int newLoc);
IMPORT("set_timer") extern void h_set_timer(int ms);
IMPORT("set_input") extern void h_set_input(const QSP_CHAR *s, int len);
IMPORT("system") extern void h_system(const QSP_CHAR *s, int len);
IMPORT("open_game") extern void h_open_game(const QSP_CHAR *s, int len, int isNew);
#ifndef QW_595
IMPORT("include_game") extern void h_include_game(const QSP_CHAR *s, int len);
IMPORT("remove_game") extern void h_remove_game(const QSP_CHAR *s, int len);
#endif
IMPORT("init_game") extern void h_init_game(int isNew);
IMPORT("open_status") extern void h_open_status(const QSP_CHAR *s, int len);
IMPORT("save_status") extern void h_save_status(const QSP_CHAR *s, int len);
IMPORT("sleep") extern void h_sleep(int ms);
IMPORT("ms_count") extern int h_ms_count(void);
IMPORT("input_box") extern void h_input_box(const QSP_CHAR *s, int len, QSP_CHAR *buf, int max);
IMPORT("version") extern void h_version(const QSP_CHAR *s, int len, QSP_CHAR *buf, int max);
#define SLEN(s) ((int)((s).End - (s).Str))
#define SP(s) ((s).Str)
static int cb_debug(QSPString s){ h_debug(SP(s), SLEN(s)); return 0; }
static int cb_is_playing(QSPString s){ return h_is_playing(SP(s), SLEN(s)); }
static int cb_play(QSPString s, int v){ h_play(SP(s), SLEN(s), v); return 0; }
static int cb_close(QSPString s){ h_close(SP(s), SLEN(s)); return 0; }
static int cb_image(QSPString s){ h_show_image(SP(s), SLEN(s)); return 0; }
static int cb_window(int t, int show){ h_show_window(t, show); return 0; }
static int cb_menu(QSPListItem *it, int n){ return h_show_menu(it, n); }
static int cb_msg(QSPString s){ h_msg(SP(s), SLEN(s)); return 0; }
static int cb_refresh(int f, int n){ h_refresh(f, n); return 0; }
static int cb_timer(int ms){ h_set_timer(ms); return 0; }
static int cb_input(QSPString s){ h_set_input(SP(s), SLEN(s)); return 0; }
static int cb_system(QSPString s){ h_system(SP(s), SLEN(s)); return 0; }
#ifdef QW_595
static int cb_open(QSPString s, int isNew){ h_open_game(SP(s), SLEN(s), isNew); return 0; }
#else
static int cb_open(QSPString s){ h_open_game(SP(s), SLEN(s), 1); return 0; }
static int cb_include(QSPString s){ h_include_game(SP(s), SLEN(s)); return 0; }
static int cb_remove(QSPString s){ h_remove_game(SP(s), SLEN(s)); return 0; }
#endif
static int cb_init(int n){ h_init_game(n); return 0; }
static int cb_open_status(QSPString s){ h_open_status(SP(s), SLEN(s)); return 0; }
static int cb_save_status(QSPString s){ h_save_status(SP(s), SLEN(s)); return 0; }
static int cb_sleep(int ms){ h_sleep(ms); return 0; }
static int cb_ms(void){ return h_ms_count(); }
static int cb_inputbox(QSPString s, QSP_CHAR *b, int m){ h_input_box(SP(s), SLEN(s), b, m); return 0; }
static int cb_version(QSPString s, QSP_CHAR *b, int m){ h_version(SP(s), SLEN(s), b, m); return 0; }
static QSPString mk(const QSP_CHAR *p, int len){ return QSPStringFromLen((QSP_CHAR *)p, len); }
static int g_len;
static unsigned char *g_save; static int g_savelen;
EXPORT("qw_init") void qw_init(unsigned seed){
#ifdef QW_595
  (void)seed; QSPInit();
#else
  QSPInit(seed);
#endif
#define CB(id,f) QSPSetCallback(id,(QSP_CALLBACK)(f))
  CB(QSP_CALL_DEBUG,cb_debug); CB(QSP_CALL_ISPLAYINGFILE,cb_is_playing); CB(QSP_CALL_PLAYFILE,cb_play);
  CB(QSP_CALL_CLOSEFILE,cb_close); CB(QSP_CALL_SHOWIMAGE,cb_image); CB(QSP_CALL_SHOWWINDOW,cb_window);
  CB(QSP_CALL_SHOWMENU,cb_menu); CB(QSP_CALL_SHOWMSGSTR,cb_msg); CB(QSP_CALL_REFRESHINT,cb_refresh);
  CB(QSP_CALL_SETTIMER,cb_timer); CB(QSP_CALL_SETINPUTSTRTEXT,cb_input); CB(QSP_CALL_SYSTEM,cb_system);
  CB(QSP_CALL_OPENGAME,cb_open);
#ifndef QW_595
  CB(QSP_CALL_INCLUDEGAME,cb_include); CB(QSP_CALL_REMOVEGAME,cb_remove);
#endif
  CB(QSP_CALL_INITGAME,cb_init); CB(QSP_CALL_OPENGAMESTATUS,cb_open_status); CB(QSP_CALL_SAVEGAMESTATUS,cb_save_status);
  CB(QSP_CALL_SLEEP,cb_sleep); CB(QSP_CALL_GETMSCOUNT,cb_ms); CB(QSP_CALL_INPUTBOX,cb_inputbox); CB(QSP_CALL_VERSION,cb_version);
}
EXPORT("qw_len") int qw_len(void){ return g_len; }
static const QSP_CHAR *ret(QSPString s){ g_len = SLEN(s); return s.Str; }
EXPORT("qw_version") const QSP_CHAR *qw_version(void){ return ret(QSPGetVersion()); }
EXPORT("qw_main_desc") const QSP_CHAR *qw_main_desc(void){ return ret(QSPGetMainDesc()); }
EXPORT("qw_vars_desc") const QSP_CHAR *qw_vars_desc(void){ return ret(QSPGetVarsDesc()); }
#ifdef QW_595
EXPORT("qw_cur_loc") const QSP_CHAR *qw_cur_loc(void){ g_len = 0; return 0; }
#else
EXPORT("qw_cur_loc") const QSP_CHAR *qw_cur_loc(void){ return ret(QSPGetCurLocation()); }
#endif
EXPORT("qw_error_desc") const QSP_CHAR *qw_error_desc(int n){ return ret(QSPGetErrorDesc(n)); }
#ifdef QW_595
EXPORT("qw_load_game") int qw_load_game(const void *d, int n, int isNew){ return QSPLoadGameWorldFromData(d, n, isNew); }
EXPORT("qw_include_game") int qw_include_game(const QSP_CHAR *f, int fl, const void *d, int n){ return 0; }
#else
EXPORT("qw_load_game") int qw_load_game(const void *d, int n, int isNew){ (void)isNew; return QSPLoadGameWorldFromData(d, n); }
EXPORT("qw_include_game") int qw_include_game(const QSP_CHAR *f, int fl, const void *d, int n){ return QSPIncludeGameWorldFromData(mk(f, fl), d, n); }
#endif
EXPORT("qw_restart") int qw_restart(int r){ return QSPRestartGame(r); }
EXPORT("qw_actions") int qw_actions(QSPListItem *o, int max){ return QSPGetActions(o, max); }
EXPORT("qw_objects") int qw_objects(QSPObjectItem *o, int max){ return QSPGetObjects(o, max); }
EXPORT("qw_sel_action") int qw_sel_action(void){ return QSPGetSelActionIndex(); }
EXPORT("qw_sel_object") int qw_sel_object(void){ return QSPGetSelObjectIndex(); }
EXPORT("qw_set_sel_action") int qw_set_sel_action(int i, int r){ return QSPSetSelActionIndex(i, r); }
EXPORT("qw_set_sel_object") int qw_set_sel_object(int i, int r){ return QSPSetSelObjectIndex(i, r); }
EXPORT("qw_exec_sel_action") int qw_exec_sel_action(int r){ return QSPExecuteSelActionCode(r); }
EXPORT("qw_windows_changed") int qw_windows_changed(void){ return QSPGetWindowsChangedState(); }
EXPORT("qw_exec_string") int qw_exec_string(const QSP_CHAR *s, int n, int r){ return QSPExecString(mk(s, n), r); }
EXPORT("qw_exec_counter") int qw_exec_counter(int r){ return QSPExecCounter(r); }
EXPORT("qw_exec_input") int qw_exec_input(int r){ return QSPExecUserInput(r); }
EXPORT("qw_set_input") void qw_set_input(const QSP_CHAR *s, int n){ QSPSetInputStrText(mk(s, n)); }
EXPORT("qw_exec_loc") int qw_exec_loc(const QSP_CHAR *s, int n, int r){ return QSPExecLocationCode(mk(s, n), r); }
EXPORT("qw_calc_str") int qw_calc_str(const QSP_CHAR *s, int n, QSP_CHAR *buf, int max, int r){ return QSPCalculateStrExpression(mk(s, n), buf, max, r); }
EXPORT("qw_debug") void qw_debug(int on){ QSPEnableDebugMode(on); }
EXPORT("qw_error") void qw_error(QSPErrorInfo *o){ *o = QSPGetLastErrorData(); }
EXPORT("qw_cur_state") void qw_cur_state(int *o){ QSPString l; int a, ln, il = 0;
#ifdef QW_595
  QSPGetCurStateData(&l, &a, &ln);
#else
  QSPGetCurStateData(&l, &a, &ln, &il);
#endif
  o[0] = (int)l.Str; o[1] = SLEN(l); o[2] = a; o[3] = ln; o[4] = il; }
EXPORT("qw_num") int qw_num(const QSP_CHAR *n, int nl, int ind){ QSP_BIGINT v = 0; QSPGetNumVarValue(mk(n, nl), ind, &v); return (int)v; }
EXPORT("qw_str") int qw_str(const QSP_CHAR *n, int nl, int ind, QSP_CHAR *buf, int max){
#ifdef QW_595
  QSPString r; buf[0] = 0; int l = 0;
  if(QSPGetStrVarValue(mk(n, nl), ind, &r) && r.Str){ l = SLEN(r); if(l > max - 1) l = max - 1; memcpy(buf, r.Str, l * sizeof(QSP_CHAR)); buf[l] = 0; }
  return l; }
#else
  buf[0] = 0; if(!QSPGetStrVarValue(mk(n, nl), ind, buf, max)) buf[0] = 0; int l = 0; while(l < max && buf[l]) ++l; return l; }
#endif
EXPORT("qw_var_count") int qw_var_count(const QSP_CHAR *n, int nl){ int c = 0; QSPGetVarValuesCount(mk(n, nl), &c); return c; }
EXPORT("qw_save") int qw_save(int refresh){
  int size = 64 * 1024; free(g_save); g_save = (unsigned char *)malloc(size); if(!g_save) return 0;
  for(int tries = 0; tries < 8; ++tries){
    if(QSPSaveGameAsData(g_save, &size, refresh)){ g_savelen = size; return 1; }
    if(size <= 0) return 0;
    void *p = realloc(g_save, size); if(!p) return 0; g_save = (unsigned char *)p;
  }
  return 0;
}
EXPORT("qw_save_ptr") void *qw_save_ptr(void){ return g_save; }
EXPORT("qw_save_len") int qw_save_len(void){ return g_savelen; }
EXPORT("qw_open_save") int qw_open_save(const void *d, int n, int r){ return QSPOpenSavedGameFromData(d, n, r); }
EXPORT("qw_alloc") void *qw_alloc(int n){ return malloc(n); }
EXPORT("qw_free") void qw_free(void *p){ free(p); }
