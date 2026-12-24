/*
 * The part of the OpenSSL interface that Postgres calls.  src/runtime/openssl.ts
 * has the functions, on top of what Node.js offers.
 */
#ifndef PORT_SSL_H
#define PORT_SSL_H

#define OPENSSL_NO_ENGINE

#include <stddef.h>
#include <stdio.h>

typedef struct SSL_CTX SSL_CTX;
typedef struct SSL SSL;
typedef struct SSL_METHOD SSL_METHOD;
typedef struct BIO BIO;
typedef struct BIO_METHOD BIO_METHOD;
typedef struct X509 X509;
typedef struct X509_NAME X509_NAME;
typedef struct X509_NAME_ENTRY X509_NAME_ENTRY;
typedef struct X509_STORE X509_STORE;
typedef struct X509_STORE_CTX X509_STORE_CTX;
typedef struct ASN1_STRING ASN1_STRING;
typedef struct ASN1_STRING ASN1_INTEGER;
typedef struct ASN1_STRING ASN1_OCTET_STRING;
typedef struct ASN1_OBJECT ASN1_OBJECT;
typedef struct BIGNUM BIGNUM;
typedef struct DH DH;
typedef struct EVP_MD EVP_MD;
typedef struct EVP_PKEY EVP_PKEY;
typedef struct BUF_MEM { size_t length; char *data; } BUF_MEM;
typedef struct GENERAL_NAME { int type; struct { ASN1_STRING *dNSName; ASN1_OCTET_STRING *iPAddress; } d; } GENERAL_NAME;
#define STACK_OF(type) struct type##_LIST

typedef int pem_password_cb(char *buf, int size, int rwflag, void *userdata);

/* error queue */
#define ERR_GET_LIB(e) ((int) (((e) >> 23) & 0xFF))
#define ERR_GET_REASON(e) (ERR_SYSTEM_ERROR(e) ? (int) ((e) & 0x7FFFFFFF) : (int) ((e) & 0x7FFFFF))
#define ERR_SYSTEM_ERROR(e) (((e) & 0x80000000) != 0)
#define ERR_LIB_SSL 20
extern unsigned int ERR_get_error(void);
extern void ERR_clear_error(void);
extern const char *ERR_reason_error_string(unsigned int e);
#define SSL_R_NO_PROTOCOLS_AVAILABLE 191
#define SSL_R_UNSUPPORTED_PROTOCOL 258
#define SSL_R_BAD_PROTOCOL_VERSION_NUMBER 116
#define SSL_R_UNKNOWN_PROTOCOL 252
#define SSL_R_UNKNOWN_SSL_VERSION 254
#define SSL_R_UNSUPPORTED_SSL_VERSION 259
#define SSL_R_WRONG_SSL_VERSION 266
#define SSL_R_WRONG_VERSION_NUMBER 267
#define SSL_R_TLSV1_ALERT_PROTOCOL_VERSION 1070
#define SSL_R_VERSION_TOO_HIGH 166
#define SSL_R_VERSION_TOO_LOW 396
#define SSL_AD_REASON_OFFSET 1000
#define SSL_AD_DECODE_ERROR 50
#define SSL_AD_INTERNAL_ERROR 80
#define SSL_AD_MISSING_EXTENSION 109
#define SSL_AD_UNRECOGNIZED_NAME 112
#define SSL_AD_NO_APPLICATION_PROTOCOL 120

/* contexts */
#define TLS1_VERSION 0x0301
#define TLS1_1_VERSION 0x0302
#define TLS1_2_VERSION 0x0303
#define TLS1_3_VERSION 0x0304
#define SSL_FILETYPE_PEM 1
#define SSL_FILETYPE_ASN1 2
#define SSL_MODE_ACCEPT_MOVING_WRITE_BUFFER 2
#define SSL_SESS_CACHE_OFF 0
#define SSL_VERIFY_PEER 1
#define SSL_VERIFY_CLIENT_ONCE 4
#define SSL_OP_SINGLE_DH_USE 0
#define SSL_OP_NO_SSLv2 0
#define SSL_OP_NO_TICKET (1 << 14)
#define SSL_OP_NO_COMPRESSION (1 << 17)
#define SSL_OP_CIPHER_SERVER_PREFERENCE (1 << 22)
#define SSL_OP_NO_SSLv3 (1 << 25)
#define SSL_OP_NO_RENEGOTIATION (1 << 30)
#define SSL_CLIENT_HELLO_SUCCESS 1
#define SSL_CLIENT_HELLO_ERROR 0
#define SSL_TLSEXT_ERR_OK 0
#define SSL_TLSEXT_ERR_ALERT_FATAL 2
#define SSL_TLSEXT_ERR_NOACK 3
#define OPENSSL_NPN_NEGOTIATED 1
#define TLSEXT_TYPE_server_name 0
#define TLSEXT_NAMETYPE_host_name 0
#define SSL_CB_HANDSHAKE_START 0x10
#define SSL_CB_HANDSHAKE_DONE 0x20
#define SSL_CB_CONNECT_LOOP 0x1001
#define SSL_CB_CONNECT_EXIT 0x1002
#define SSL_CB_ACCEPT_LOOP 0x2001
#define SSL_CB_ACCEPT_EXIT 0x2002
#define SSL_CB_READ_ALERT 0x4004
#define SSL_CB_WRITE_ALERT 0x4008
extern const SSL_METHOD *SSLv23_method(void);
extern SSL_CTX *SSL_CTX_new(const SSL_METHOD *method);
extern void SSL_CTX_free(SSL_CTX *ctx);
extern void SSL_CTX_set_default_passwd_cb(SSL_CTX *ctx, pem_password_cb *cb);
extern void SSL_CTX_set_default_passwd_cb_userdata(SSL_CTX *ctx, void *data);
extern int SSL_CTX_use_certificate_chain_file(SSL_CTX *ctx, const char *file);
extern int SSL_CTX_use_PrivateKey_file(SSL_CTX *ctx, const char *file, int type);
extern int SSL_CTX_check_private_key(const SSL_CTX *ctx);
extern int SSL_CTX_load_verify_locations(SSL_CTX *ctx, const char *file, const char *dir);
extern int SSL_CTX_set_default_verify_paths(SSL_CTX *ctx);
extern STACK_OF(X509_NAME) *SSL_load_client_CA_file(const char *file);
extern void SSL_CTX_set_client_CA_list(SSL_CTX *ctx, STACK_OF(X509_NAME) *list);
extern STACK_OF(X509_NAME) *SSL_CTX_get_client_CA_list(const SSL_CTX *ctx);
extern STACK_OF(X509_NAME) *SSL_dup_CA_list(STACK_OF(X509_NAME) *list);
extern void SSL_set_client_CA_list(SSL *ssl, STACK_OF(X509_NAME) *list);
extern X509_STORE *SSL_CTX_get_cert_store(const SSL_CTX *ctx);
extern void SSL_CTX_set1_cert_store(SSL_CTX *ctx, X509_STORE *store);
extern void SSL_CTX_set_mode(SSL_CTX *ctx, int mode);
extern int SSL_CTX_set_min_proto_version(SSL_CTX *ctx, int version);
extern int SSL_CTX_set_max_proto_version(SSL_CTX *ctx, int version);
extern int SSL_CTX_set_num_tickets(SSL_CTX *ctx, int n);
extern void SSL_CTX_set_options(SSL_CTX *ctx, int options);
extern void SSL_CTX_set_session_cache_mode(SSL_CTX *ctx, int mode);
extern int SSL_CTX_set_tmp_dh(SSL_CTX *ctx, DH *dh);
extern int SSL_CTX_set1_groups_list(SSL_CTX *ctx, const char *list);
extern int SSL_CTX_set_cipher_list(SSL_CTX *ctx, const char *list);
extern int SSL_CTX_set_ciphersuites(SSL_CTX *ctx, const char *list);
extern void SSL_CTX_set_info_callback(SSL_CTX *ctx, void (*cb) (const SSL *ssl, int type, int val));
extern void SSL_CTX_set_alpn_select_cb(SSL_CTX *ctx, int (*cb) (SSL *ssl, const unsigned char **out, unsigned char *outlen, const unsigned char *in, unsigned int inlen, void *arg), void *arg);
extern void SSL_CTX_set_client_hello_cb(SSL_CTX *ctx, int (*cb) (SSL *ssl, int *al, void *arg), void *arg);
extern void SSL_CTX_set_keylog_callback(SSL_CTX *ctx, void (*cb) (const SSL *ssl, const char *line));
extern X509 *SSL_CTX_get0_certificate(const SSL_CTX *ctx);
extern EVP_PKEY *SSL_CTX_get0_privatekey(const SSL_CTX *ctx);
extern int SSL_CTX_get0_chain_certs(const SSL_CTX *ctx, STACK_OF(X509) **chain);

/* connections */
#define SSL_ERROR_NONE 0
#define SSL_ERROR_SSL 1
#define SSL_ERROR_WANT_READ 2
#define SSL_ERROR_WANT_WRITE 3
#define SSL_ERROR_SYSCALL 5
#define SSL_ERROR_ZERO_RETURN 6
extern SSL *SSL_new(SSL_CTX *ctx);
extern void SSL_free(SSL *ssl);
extern void SSL_set_bio(SSL *ssl, BIO *rbio, BIO *wbio);
extern int SSL_set_ex_data(SSL *ssl, int idx, void *data);
extern void *SSL_get_ex_data(const SSL *ssl, int idx);
#define SSL_set_app_data(ssl, data) SSL_set_ex_data(ssl, 0, data)
#define SSL_get_app_data(ssl) SSL_get_ex_data(ssl, 0)
extern int SSL_get_ex_data_X509_STORE_CTX_idx(void);
extern void SSL_set_verify(SSL *ssl, int mode, int (*cb) (int ok, X509_STORE_CTX *ctx));
extern int SSL_use_cert_and_key(SSL *ssl, X509 *cert, EVP_PKEY *key, STACK_OF(X509) *chain, int override);
extern int SSL_use_PrivateKey_file(SSL *ssl, const char *file, int type);
extern int SSL_check_private_key(const SSL *ssl);
extern SSL_CTX *SSL_get_SSL_CTX(const SSL *ssl);
extern int SSL_set_tlsext_host_name(SSL *ssl, const char *name);
extern int SSL_set_alpn_protos(SSL *ssl, const unsigned char *protos, unsigned int len);
extern void SSL_set_options(SSL *ssl, int options);
extern void SSL_clear_options(SSL *ssl, int options);
extern int SSL_accept(SSL *ssl);
extern int SSL_connect(SSL *ssl);
extern int SSL_read(SSL *ssl, void *buf, int num);
extern int SSL_write(SSL *ssl, const void *buf, int num);
extern int SSL_pending(const SSL *ssl);
extern int SSL_get_read_ahead(const SSL *ssl);
extern int SSL_shutdown(SSL *ssl);
extern int SSL_get_error(const SSL *ssl, int ret);
extern const char *SSL_state_string_long(const SSL *ssl);
extern int SSL_client_hello_get0_ext(SSL *ssl, unsigned int type, const unsigned char **out, size_t *outlen);
extern int SSL_select_next_proto(unsigned char **out, unsigned char *outlen, const unsigned char *server, unsigned int server_len, const unsigned char *client, unsigned int client_len);
extern void SSL_get0_alpn_selected(const SSL *ssl, const unsigned char **data, unsigned int *len);
extern X509 *SSL_get_peer_certificate(const SSL *ssl);
extern X509 *SSL_get_certificate(const SSL *ssl);
extern int SSL_get_verify_result(const SSL *ssl);
extern int SSL_get_cipher_bits(const SSL *ssl, int *bits);
extern const char *SSL_get_version(const SSL *ssl);
extern const char *SSL_get_cipher(const SSL *ssl);
extern const void *SSL_get_current_compression(const SSL *ssl);

/* certificates */
#define NID_undef 0
#define NID_md5 4
#define NID_commonName 13
#define NID_sha1 64
#define NID_subject_alt_name 85
#define GEN_DNS 2
#define GEN_IPADD 7
#define EVP_MAX_MD_SIZE 64
#define X509_V_FLAG_CRL_CHECK 4
#define X509_V_FLAG_CRL_CHECK_ALL 8
#define X509_V_ERR_UNABLE_TO_GET_ISSUER_CERT_LOCALLY 20
#define XN_FLAG_RFC2253 0x1110317
#define ASN1_STRFLGS_ESC_MSB 4
#define ASN1_STRFLGS_UTF8_CONVERT 0x10
#define ASN1_STRFLGS_RFC2253 0x317
extern void X509_free(X509 *cert);
extern X509_NAME *X509_get_subject_name(const X509 *cert);
extern X509_NAME *X509_get_issuer_name(const X509 *cert);
extern ASN1_INTEGER *X509_get_serialNumber(X509 *cert);
extern int X509_get_signature_info(X509 *cert, int *mdnid, int *pknid, int *secbits, unsigned int *flags);
extern int X509_digest(const X509 *cert, const EVP_MD *type, unsigned char *md, unsigned int *len);
extern void *X509_get_ext_d2i(const X509 *cert, int nid, int *crit, int *idx);
extern int sk_GENERAL_NAME_num(const STACK_OF(GENERAL_NAME) *list);
extern GENERAL_NAME *sk_GENERAL_NAME_value(const STACK_OF(GENERAL_NAME) *list, int i);
extern void GENERAL_NAME_free(GENERAL_NAME *name);
extern void sk_GENERAL_NAME_pop_free(STACK_OF(GENERAL_NAME) *list, void (*fn) (GENERAL_NAME *name));
extern int X509_NAME_entry_count(const X509_NAME *name);
extern X509_NAME_ENTRY *X509_NAME_get_entry(const X509_NAME *name, int loc);
extern int X509_NAME_get_index_by_NID(X509_NAME *name, int nid, int lastpos);
extern int X509_NAME_get_text_by_NID(X509_NAME *name, int nid, char *buf, int len);
extern ASN1_OBJECT *X509_NAME_ENTRY_get_object(const X509_NAME_ENTRY *ne);
extern ASN1_STRING *X509_NAME_ENTRY_get_data(const X509_NAME_ENTRY *ne);
extern int X509_NAME_print_ex(BIO *out, const X509_NAME *name, int indent, unsigned int flags);
extern int X509_STORE_load_locations(X509_STORE *store, const char *file, const char *dir);
extern int X509_STORE_set_flags(X509_STORE *store, unsigned int flags);
extern int X509_STORE_CTX_get_error(const X509_STORE_CTX *ctx);
extern int X509_STORE_CTX_get_error_depth(const X509_STORE_CTX *ctx);
extern X509 *X509_STORE_CTX_get_current_cert(const X509_STORE_CTX *ctx);
extern void *X509_STORE_CTX_get_ex_data(const X509_STORE_CTX *ctx, int idx);
extern const char *X509_verify_cert_error_string(int n);
extern int OBJ_obj2nid(const ASN1_OBJECT *o);
extern const char *OBJ_nid2sn(int n);
extern const char *OBJ_nid2ln(int n);
extern const EVP_MD *EVP_sha256(void);
extern const EVP_MD *EVP_get_digestbynid(int nid);
extern const unsigned char *ASN1_STRING_get0_data(const ASN1_STRING *s);
extern int ASN1_STRING_length(const ASN1_STRING *s);
extern int ASN1_STRING_print_ex(BIO *out, const ASN1_STRING *str, unsigned int flags);
extern BIGNUM *ASN1_INTEGER_to_BN(const ASN1_INTEGER *ai, BIGNUM *bn);
extern char *BN_bn2dec(const BIGNUM *a);
extern void BN_free(BIGNUM *a);
extern void OPENSSL_free(void *p);

/* streams */
#define BIO_CLOSE 1
#define BIO_CTRL_EOF 2
#define BIO_CTRL_FLUSH 11
#define BIO_TYPE_SOURCE_SINK 0x0400
extern const BIO_METHOD *BIO_s_mem(void);
extern BIO *BIO_new(const BIO_METHOD *method);
extern BIO *BIO_new_mem_buf(const void *buf, int len);
extern int BIO_free(BIO *b);
extern int BIO_get_new_index(void);
extern BIO_METHOD *BIO_meth_new(int type, const char *name);
extern void BIO_meth_free(BIO_METHOD *method);
extern int BIO_meth_set_write(BIO_METHOD *method, int (*fn) (BIO *h, const char *buf, int size));
extern int BIO_meth_set_read(BIO_METHOD *method, int (*fn) (BIO *h, char *buf, int size));
extern int BIO_meth_set_ctrl(BIO_METHOD *method, long (*fn) (BIO *h, int cmd, long num, void *ptr));
extern void BIO_set_data(BIO *b, void *ptr);
extern void *BIO_get_data(BIO *b);
extern void BIO_set_init(BIO *b, int init);
extern void BIO_clear_retry_flags(BIO *b);
extern void BIO_set_retry_read(BIO *b);
extern void BIO_set_retry_write(BIO *b);
extern int BIO_set_close(BIO *b, int flag);
extern int BIO_write(BIO *b, const void *data, int len);
extern int BIO_printf(BIO *b, const char *format, ...);
extern int BIO_get_mem_ptr(BIO *b, BUF_MEM **out);
extern int BIO_get_mem_data(BIO *b, char **out);

/* Diffie-Hellman */
#define DH_CHECK_P_NOT_PRIME 1
#define DH_CHECK_P_NOT_SAFE_PRIME 2
#define DH_NOT_SUITABLE_GENERATOR 8
extern DH *PEM_read_DHparams(FILE *fp, DH **x, pem_password_cb *cb, void *u);
extern DH *PEM_read_bio_DHparams(BIO *bp, DH **x, pem_password_cb *cb, void *u);
extern int DH_check(const DH *dh, int *codes);
extern void DH_free(DH *dh);

/* The loaded configuration on its way to a new server process. */
extern void ssl_send_context(SSL_CTX *ctx, bool sni);
extern void ssl_send_host(int kind, SSL_CTX *ctx, const char *file, int line, const char *ca);
extern void ssl_send_name(const char *hostname);
extern SSL_CTX *ssl_receive_context(bool *sni);
extern bool ssl_receive_host(int *kind, SSL_CTX **ctx, const char **file, int *line, const char **ca);
extern const char *ssl_receive_name(void);

#endif
