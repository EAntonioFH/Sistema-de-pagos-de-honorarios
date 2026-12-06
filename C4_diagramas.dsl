workspace "Sistema de Gestión de Pago de Honorarios" "Modelo C4 basado en SRS-E6-HON-001. Arquitectura por capas con la seguridad priorizada sobre la eficiencia." {

    model {
        !impliedRelationships false

        // ------------------------------------------------------------
        // Personas (stakeholders del SRS)
        // ------------------------------------------------------------
        empleado   = person "Empleado por honorarios" "STK-01. Tramita su pago mensual desde PC o celular." "Usuario"
        jefe       = person "Jefe de Área" "STK-02. Solicita contratación y aprueba en primer nivel." "Usuario"
        rh         = person "Recursos Humanos" "STK-03. Valida el proyecto y registra el monto confidencial." "Usuario"
        finanzas   = person "Finanzas" "STK-04. Aprueba en segundo nivel, valida impuestos y registra el pago." "Usuario"
        directivos = person "Directivos" "STK-05. Consulta de solo lectura (panel y reportes)." "Usuario"
        ti         = person "Soporte TI" "STK-06. Administra servidor, red y respaldos." "Soporte"

        // ------------------------------------------------------------
        // Sistemas externos
        // ------------------------------------------------------------
        smtp   = softwareSystem "Servidor SMTP" "Envío de correos 24/7." "Externo"
        bancos = softwareSystem "Bancos (BBVA / Banamex)" "Cheque o SPEI. Sin integración: Finanzas paga fuera del sistema (SUP-04)." "Externo"
        sat    = softwareSystem "SAT" "Normativa fiscal. Sin integración: Finanzas parametriza las tasas." "Externo"

        // ------------------------------------------------------------
        // Sistema en construcción
        // ------------------------------------------------------------
        honorarios = softwareSystem "Sistema de Gestión de Pago de Honorarios" "Digitaliza, centraliza y da trazabilidad al ciclo mensual de contratación y pago." {

            web = container "Aplicación Web" "Interfaz responsiva para todos los roles." "HTML5, CSS3, JavaScript" "Navegador"

            proxy = container "Reverse proxy" "Termina TLS, aplica límite de peticiones y cabeceras de seguridad. Único componente expuesto." "Nginx" "Borde"

            api = container "Backend" "Monolito modular organizado en capas. Concentra autorización, reglas y auditoría." "Tecnología por definir" {

                // ---- Capa de Presentación ----
                ctrl = component "Controladores REST" "Reciben peticiones, validan forma, mapean a DTO y delegan. Sin reglas de negocio ni acceso a datos." "Capa de Presentación" "Presentacion"

                // ---- Seguridad (transversal) ----
                seguridad = component "Módulo de Seguridad" "Autenticación, sesión, RBAC y verificación de pertenencia (área o titular). Deniega por defecto." "Transversal" "Seguridad"

                // ---- Capa de Aplicación (un servicio por caso de uso) ----
                svcContratacion = component "Servicio de Contratación" "RF-001. Orquesta solicitud de contratación y acuerdo de monto." "Capa de Aplicación" "Aplicacion"
                svcExpediente   = component "Servicio de Expediente" "RF-002. Inicio de trámite mensual y carga documental." "Capa de Aplicación" "Aplicacion"
                svcFlujo        = component "Servicio de Flujo de Aprobación" "RF-003. Jefe de Área, luego Finanzas. Rechazo con motivo." "Capa de Aplicación" "Aplicacion"
                svcFiscal       = component "Servicio de Cálculo Fiscal" "RF-004. Cálculo preliminar y ajuste de Finanzas." "Capa de Aplicación" "Aplicacion"
                svcDocumentos   = component "Servicio de Documentos" "RF-005. Recibos y oficios en PDF con sello interno." "Capa de Aplicación" "Aplicacion"
                svcPagos        = component "Servicio de Pagos" "RF-006. Registro de cheque o SPEI." "Capa de Aplicación" "Aplicacion"
                svcNotif        = component "Servicio de Notificaciones" "RF-006. Registra eventos de aviso en el outbox." "Capa de Aplicación" "Aplicacion"
                svcReportes     = component "Servicio de Reportes" "RF-007. Panel y consultas con alcance por rol." "Capa de Aplicación" "Aplicacion"

                // ---- Capa de Dominio ----
                domContratacion = component "Agregado Contratación" "SolicitudContratación, Proyecto y AcuerdoMonto. Invariantes de monto y periodo." "Capa de Dominio" "Dominio"
                domSolicitud    = component "Agregado Solicitud de Pago" "Máquina de estados y Aprobaciones. Única vía para cambiar de estado." "Capa de Dominio" "Dominio"
                domExpediente   = component "Agregado Expediente" "Documentos y datos fiscales. Reglas de completitud y vigencia (3 meses)." "Capa de Dominio" "Dominio"
                domFiscal       = component "Reglas Fiscales" "Calculadora pura: bruto, retenciones, neto. Sin I/O." "Capa de Dominio" "Dominio"
                domPago         = component "Agregado Pago" "Método, fecha y confirmación. Solo con solicitud aprobada." "Capa de Dominio" "Dominio"

                // ---- Capa de Infraestructura ----
                repos        = component "Repositorios" "Persistencia de agregados (implementan puertos del Dominio)." "Capa de Infraestructura" "Infraestructura"
                repoAcuerdos = component "Repositorio de Acuerdos de Monto" "Acceso exclusivo al esquema confidencial con rol de BD aislado." "Capa de Infraestructura" "Infraestructura"
                almacen      = component "Adaptador de Almacenamiento" "Guarda y entrega archivos con nombre aleatorio fuera del directorio público." "Capa de Infraestructura" "Infraestructura"
                pdf          = component "Adaptador de PDF y Sello" "Genera PDF con folio, fecha y hash SHA-256." "Capa de Infraestructura" "Infraestructura"
                outbox       = component "Outbox de Notificaciones" "Cola transaccional de avisos pendientes." "Capa de Infraestructura" "Infraestructura"
                bitacora     = component "Bitácora de Auditoría" "Registro append-only de cambios de estado." "Capa de Infraestructura" "Infraestructura"
                consultas    = component "Consultas de Reportes" "Consultas de solo lectura con rol de BD sin escritura." "Capa de Infraestructura" "Infraestructura"
            }

            worker = container "Worker de notificaciones" "Lee el outbox y envía correos con reintentos, 24 h. No acepta conexiones entrantes." "Proceso asíncrono" "Interno"

            db = container "Base de datos" "Datos transaccionales (ACID), esquema confidencial de acuerdos, bitácora y outbox." "PostgreSQL" "Base de datos"

            archivos = container "Almacén de archivos" "Documentos del expediente y PDF emitidos. Fuera del directorio público." "Sistema de archivos" "Base de datos"
        }

        // ------------------------------------------------------------
        // Relaciones: nivel contexto
        // ------------------------------------------------------------
        empleado   -> honorarios "Carga documentos, consulta estatus y descarga recibos"
        jefe       -> honorarios "Solicita contratación y aprueba trámites de su área"
        rh         -> honorarios "Valida proyectos y registra montos confidenciales"
        finanzas   -> honorarios "Aprueba, valida impuestos y registra pagos"
        directivos -> honorarios "Consulta panel y reportes"
        ti         -> honorarios "Administra servidor, red y respaldos"
        honorarios -> smtp "Envía notificaciones" "SMTP"
        smtp       -> empleado "Entrega avisos por correo"
        finanzas   -> bancos "Emite cheque o SPEI (fuera del sistema)"
        finanzas   -> sat "Consulta tasas y normativa vigente (fuera del sistema)"

        // ------------------------------------------------------------
        // Relaciones: nivel contenedor
        // ------------------------------------------------------------
        empleado   -> web "Usa" "HTTPS"
        jefe       -> web "Usa" "HTTPS"
        rh         -> web "Usa" "HTTPS"
        finanzas   -> web "Usa" "HTTPS"
        directivos -> web "Usa" "HTTPS"
        ti         -> db "Administra y respalda"
        ti         -> archivos "Respalda"
        web        -> proxy "Llama a /api" "HTTPS/JSON"
        proxy      -> web "Entrega archivos estáticos" "HTTPS"
        proxy      -> api "Reenvía peticiones /api" "HTTP interno"
        api        -> db "Lee y escribe (transacciones ACID)" "SQL"
        api        -> archivos "Guarda y entrega documentos tras autorizar"
        worker     -> db "Lee outbox y marca envíos" "SQL"
        worker     -> smtp "Envía correos" "SMTP"

        // ------------------------------------------------------------
        // Relaciones: nivel componente (flujo de dependencias entre capas)
        // ------------------------------------------------------------
        proxy -> ctrl "Reenvía peticiones /api" "HTTP interno"

        // Presentación -> Seguridad y Aplicación
        ctrl -> seguridad "Autentica cada petición"
        ctrl -> svcContratacion "Delega caso de uso"
        ctrl -> svcExpediente "Delega caso de uso"
        ctrl -> svcFlujo "Delega caso de uso"
        ctrl -> svcFiscal "Delega caso de uso"
        ctrl -> svcDocumentos "Delega caso de uso"
        ctrl -> svcPagos "Delega caso de uso"
        ctrl -> svcReportes "Delega caso de uso"

        // Aplicación -> Seguridad (autorización y pertenencia)
        svcContratacion -> seguridad "Verifica permiso y pertenencia"
        svcExpediente   -> seguridad "Verifica permiso y pertenencia"
        svcFlujo        -> seguridad "Verifica permiso y pertenencia"
        svcFiscal       -> seguridad "Verifica permiso"
        svcDocumentos   -> seguridad "Verifica permiso y pertenencia"
        svcPagos        -> seguridad "Verifica permiso"
        svcReportes     -> seguridad "Determina alcance por rol"

        // Aplicación -> Dominio
        svcContratacion -> domContratacion "Ejecuta reglas"
        svcExpediente   -> domExpediente "Ejecuta reglas"
        svcFlujo        -> domSolicitud "Ejecuta transiciones"
        svcFiscal       -> domFiscal "Calcula"
        svcPagos        -> domPago "Ejecuta reglas"

        // Aplicación -> Aplicación (colaboración entre casos de uso)
        svcFlujo -> svcFiscal "Solicita cálculo preliminar"
        svcFlujo -> svcDocumentos "Genera recibo y oficio al aprobar Finanzas"
        svcFlujo -> svcNotif "Publica eventos de estado"
        svcPagos -> svcNotif "Publica evento de pago"

        // Aplicación -> Infraestructura (a través de interfaces)
        svcContratacion -> repoAcuerdos "Persiste acuerdos"
        svcContratacion -> repos "Persiste contratación"
        svcContratacion -> bitacora "Audita"
        svcExpediente   -> repos "Persiste expediente"
        svcExpediente   -> almacen "Guarda documentos"
        svcExpediente   -> bitacora "Audita"
        svcFlujo        -> repos "Persiste solicitud y aprobaciones"
        svcFlujo        -> bitacora "Audita cada cambio de estado"
        svcFiscal       -> repos "Lee tasas y guarda cálculo"
        svcDocumentos   -> pdf "Genera PDF y sello"
        svcDocumentos   -> almacen "Guarda y entrega PDF"
        svcDocumentos   -> repos "Registra folio y hash"
        svcDocumentos   -> bitacora "Audita"
        svcPagos        -> repos "Persiste pago"
        svcPagos        -> bitacora "Audita"
        svcNotif        -> outbox "Encola aviso"
        svcReportes     -> consultas "Consulta"

        // Infraestructura -> recursos
        repos        -> db "SQL" "rol de lectura y escritura"
        repoAcuerdos -> db "SQL" "rol aislado"
        outbox       -> db "SQL"
        bitacora     -> db "Solo INSERT y SELECT" "rol append-only"
        consultas    -> db "SQL" "rol de solo lectura"
        almacen      -> archivos "Lee y escribe archivos"

        // ------------------------------------------------------------
        // Despliegue
        // ------------------------------------------------------------
        produccion = deploymentEnvironment "Producción" {
            deploymentNode "Dispositivo del usuario" "PC o celular" "Chrome, Firefox, Edge o Safari" {
                containerInstance web
            }
            deploymentNode "Servidor on-premise" "Linux LTS endurecido" "Ubuntu Server 22.04 LTS o similar" {
                deploymentNode "Zona expuesta (DMZ)" "Segmento de red o contenedor aislado" "Único con puerto publicado" {
                    containerInstance proxy
                }
                deploymentNode "Zona interna" "Segmento de red o contenedores sin puertos publicados" "Solo accesible desde la DMZ" {
                    containerInstance api
                    containerInstance worker
                    containerInstance archivos
                    containerInstance db
                }
            }
        }
    }

    views {

        systemContext honorarios "C1_Contexto" "Contexto del sistema de honorarios" {
            include *
            autolayout lr
        }

        container honorarios "C2_Contenedores" "Contenedores en el servidor on-premise" {
            include *
            autolayout lr
        }

        component api "C3_Componentes_por_Capas" "Componentes del backend agrupados por capa" {
            include *
            autolayout tb
        }

        dynamic honorarios "Secuencia_Ciclo_Mensual" "Ciclo mensual: del trámite al pago" {
            empleado -> web "Inicia trámite y carga documentos"
            web -> proxy "POST /api/solicitudes"
            proxy -> api "Reenvía petición"
            api -> db "Valida y registra estado Enviada y bitácora"
            jefe -> web "Revisa y aprueba (o rechaza con motivo)"
            web -> proxy "POST aprobar-jefe"
            proxy -> api "Reenvía petición"
            api -> db "Estado Aprobada por Jefe, cálculo preliminar y bitácora"
            finanzas -> web "Valida impuestos y aprueba (o rechaza con motivo)"
            web -> proxy "POST aprobar-finanzas"
            proxy -> api "Reenvía petición"
            api -> archivos "Guarda recibo y oficio PDF con sello"
            api -> db "Estado Aprobada por Finanzas, evento en outbox y bitácora"
            worker -> db "Lee eventos pendientes"
            worker -> smtp "Envía correo"
            smtp -> empleado "Notifica aprobación (espera aprox. 15 días)"
            finanzas -> bancos "Ejecuta cheque o SPEI (fuera del sistema)"
            finanzas -> web "Registra método y confirmación de pago"
            web -> proxy "POST registrar-pago"
            proxy -> api "Reenvía petición"
            api -> db "Registra pago, evento en outbox y bitácora"
            worker -> smtp "Envía aviso de pago"
            smtp -> empleado "Recoger cheque o depósito realizado"
            autolayout lr
        }

        // ============================================================
        // ADICIÓN 1: secuencia de contratación (ámbito honorarios,
        // solo personas/contenedores/sistemas — igual que el original)
        // ============================================================
        dynamic honorarios "Secuencia_Contratacion" "Fase previa: solicitud de contratación y acuerdo de monto confidencial" {
            jefe -> web "Solicita contratación de empleado"
            web -> proxy "POST /api/contrataciones"
            proxy -> api "Reenvía petición"
            api -> db "Registra solicitud de contratación y bitácora"
            rh -> web "Valida proyecto y registra monto confidencial"
            web -> proxy "POST /api/contrataciones/{id}/acuerdo-monto"
            proxy -> api "Reenvía petición"
            api -> db "Registra acuerdo de monto en esquema confidencial y bitácora"
            autolayout lr
        }

        // ============================================================
        // ADICIÓN 2: detalle interno del backend (ámbito api,
        // permite componentes; mismos elementos del C3)
        // ============================================================
        dynamic api "Secuencia_Detalle_Backend" "Detalle interno del backend en el flujo de aprobación" {
            ctrl -> seguridad "Autentica cada petición"
            ctrl -> svcFlujo "Delega caso de uso"
            svcFlujo -> seguridad "Verifica permiso y pertenencia"
            svcFlujo -> domSolicitud "Transición a Aprobada por Jefe"
            svcFlujo -> svcFiscal "Solicita cálculo preliminar"
            svcFiscal -> domFiscal "Calcula bruto, retenciones, neto"
            svcFiscal -> repos "Persiste cálculo"
            svcFlujo -> bitacora "Audita cambio de estado"
            svcFlujo -> svcDocumentos "Genera recibo y oficio al aprobar Finanzas"
            svcDocumentos -> pdf "Genera PDF y sello"
            svcDocumentos -> almacen "Guarda y entrega PDF"
            svcDocumentos -> repos "Registra folio y hash"
            svcFlujo -> svcNotif "Publica evento de estado"
            svcNotif -> outbox "Encola aviso"
            autolayout lr
        }

        deployment honorarios produccion "D1_Despliegue" "Zonas de confianza en el servidor on-premise" {
            include *
            autolayout lr
        }

        styles {
            element "Person" {
                shape Person
                background #1f4e79
                color #ffffff
            }
            element "Soporte" {
                background #5b6b7a
            }
            element "Externo" {
                background #8c8c8c
                color #ffffff
            }
            element "Software System" {
                background #0b5394
                color #ffffff
            }
            element "Container" {
                background #2e75b6
                color #ffffff
            }
            element "Navegador" {
                shape WebBrowser
            }
            element "Borde" {
                background #c0504d
            }
            element "Interno" {
                background #4f6d8f
            }
            element "Base de datos" {
                shape Cylinder
            }
            element "Presentacion" {
                background #4a90d9
                color #ffffff
            }
            element "Seguridad" {
                background #c0504d
                color #ffffff
            }
            element "Aplicacion" {
                background #2e8b57
                color #ffffff
            }
            element "Dominio" {
                background #b8860b
                color #ffffff
            }
            element "Infraestructura" {
                background #6c757d
                color #ffffff
            }
            relationship "Relationship" {
                routing Orthogonal
            }
        }
    }
}
