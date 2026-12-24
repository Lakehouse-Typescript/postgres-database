// config_info.c
//   Common code for pg_config output
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/common/config_info.c
import { pstrdup } from '../backend/utils/mmgr/mcxt.ts';
import { ConfigData } from '../include/common/config_info.ts';
import { cleanup_path, get_doc_path, get_etc_path, get_html_path, get_include_path, get_includeserver_path, get_lib_path, get_locale_path, get_man_path, get_pkginclude_path, get_pkglib_path, get_share_path } from '../port/path.ts';
import { $, Arr, Ptr, allocObjs, newBytes } from '../runtime/c.ts';
import { strlcat, strlcpy, strrchr } from '../runtime/libc.ts';

/**
 * get_configdata(const char *my_exec_path, size_t *configdata_len)
 *
 * Get configure-time constants. The caller is responsible
 * for pfreeing the result.
 */
export function get_configdata(my_exec_path: Ptr, configdata_len: Arr<number>): ConfigData {
  let configdata: ConfigData = null;
  let lastsep: Ptr = null;
  let i: number = 0;
  // Adjust this to match the number of items filled below
  configdata_len[0] = 23;
  configdata = allocObjs(ConfigData, configdata_len[0]);
  ConfigData.at(configdata, i).name = pstrdup($("BINDIR"));
  const path = newBytes(1024);
  strlcpy(path, my_exec_path, 1024);
  lastsep = strrchr(path, 47 /* \x2f */);
  if (lastsep) {
    lastsep.$m.i8[lastsep.$o] = 0 /* \x0 */;
  }
  cleanup_path(path);
  ConfigData.at(configdata, i).setting = pstrdup(path);
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("DOCDIR"));
  get_doc_path(my_exec_path, path);
  cleanup_path(path);
  ConfigData.at(configdata, i).setting = pstrdup(path);
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("HTMLDIR"));
  get_html_path(my_exec_path, path);
  cleanup_path(path);
  ConfigData.at(configdata, i).setting = pstrdup(path);
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("INCLUDEDIR"));
  get_include_path(my_exec_path, path);
  cleanup_path(path);
  ConfigData.at(configdata, i).setting = pstrdup(path);
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("PKGINCLUDEDIR"));
  get_pkginclude_path(my_exec_path, path);
  cleanup_path(path);
  ConfigData.at(configdata, i).setting = pstrdup(path);
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("INCLUDEDIR-SERVER"));
  get_includeserver_path(my_exec_path, path);
  cleanup_path(path);
  ConfigData.at(configdata, i).setting = pstrdup(path);
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("LIBDIR"));
  get_lib_path(my_exec_path, path);
  cleanup_path(path);
  ConfigData.at(configdata, i).setting = pstrdup(path);
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("PKGLIBDIR"));
  get_pkglib_path(my_exec_path, path);
  cleanup_path(path);
  ConfigData.at(configdata, i).setting = pstrdup(path);
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("LOCALEDIR"));
  get_locale_path(my_exec_path, path);
  cleanup_path(path);
  ConfigData.at(configdata, i).setting = pstrdup(path);
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("MANDIR"));
  get_man_path(my_exec_path, path);
  cleanup_path(path);
  ConfigData.at(configdata, i).setting = pstrdup(path);
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("SHAREDIR"));
  get_share_path(my_exec_path, path);
  cleanup_path(path);
  ConfigData.at(configdata, i).setting = pstrdup(path);
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("SYSCONFDIR"));
  get_etc_path(my_exec_path, path);
  cleanup_path(path);
  ConfigData.at(configdata, i).setting = pstrdup(path);
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("PGXS"));
  get_pkglib_path(my_exec_path, path);
  strlcat(path, $("/pgxs/src/makefiles/pgxs.mk"), 1024);
  cleanup_path(path);
  ConfigData.at(configdata, i).setting = pstrdup(path);
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("CONFIGURE"));
  ConfigData.at(configdata, i).setting = pstrdup($(" '--with-ssl=openssl' '--with-lz4' '--with-zstd' '--without-readline'"));
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("CC"));
  ConfigData.at(configdata, i).setting = pstrdup($(""));
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("CPPFLAGS"));
  ConfigData.at(configdata, i).setting = pstrdup($(""));
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("CFLAGS"));
  ConfigData.at(configdata, i).setting = pstrdup($(""));
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("CFLAGS_SL"));
  ConfigData.at(configdata, i).setting = pstrdup($(""));
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("LDFLAGS"));
  ConfigData.at(configdata, i).setting = pstrdup($(""));
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("LDFLAGS_EX"));
  ConfigData.at(configdata, i).setting = pstrdup($(""));
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("LDFLAGS_SL"));
  ConfigData.at(configdata, i).setting = pstrdup($(""));
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("LIBS"));
  ConfigData.at(configdata, i).setting = pstrdup($(""));
  i++;
  ConfigData.at(configdata, i).name = pstrdup($("VERSION"));
  ConfigData.at(configdata, i).setting = pstrdup($("PostgreSQL 19.0"));
  i++;
  return configdata;
}
