// KijaniKiosk kk-payments delivery pipeline
//
//   Build and Verify   Lint -> Verify (tests || audit || alert rules || manifests) -> Image
//   Staging            Deploy to Staging -> Smoke Test Staging
//   Approval           a named person approves and must give a reason
//   Production         Deploy to Production -> Verify Production
//
// A merge to main starts a run (SCM poll every two minutes). One image is built
// per run, tagged <semver>-<git-sha>, and promoted by digest: production gets
// the exact bytes that passed the staging smoke test. The approval gate is
// only reached if that smoke test passes.
//
// Jenkins, the registry and the receipt chains are defined in ci/. The
// namespaces, the deployer identity and the environment configuration come
// from infrastructure/ (Terraform + Ansible).

pipeline {
    // No global agent: the approval stage must not hold an executor while it waits.
    agent none

    options {
        timestamps()
        // Queue rather than abort: a newer commit waits, it never cancels a running deploy.
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '30', artifactNumToKeepStr: '10'))
    }

    triggers {
        pollSCM('H/2 * * * *')
    }

    parameters {
        choice(
            name: 'SIMULATE_FAULT',
            choices: ['none', 'unready-config', 'failing-smoke-test'],
            description: '''Demo only. Leave on "none" for real releases.
unready-config: the staging pods start without DB_HOST, never become Ready, and the rollout is rolled back.
failing-smoke-test: the release deploys, the smoke test fails, and staging is returned to the previous image.'''
        )
    }

    environment {
        APP_DIR             = 'services/kk-payments'
        IMAGE_NAME          = 'kk-payments'
        // The Docker daemon pushes through localhost; the cluster pulls the same
        // repository through the host's address on the minikube network.
        REGISTRY_PUSH       = 'localhost:5000'
        REGISTRY_PULL       = '192.168.49.1:5000'
        STAGING_URL         = 'http://192.168.49.2:30081'
        PRODUCTION_URL      = 'http://192.168.49.2:30001'
        KUBE_CREDENTIALS_ID = 'kk-deployer-kubeconfig'
        // The agent container has no writable $HOME. The cache lives in JENKINS_HOME
        // (shared via --volumes-from) so it survives between runs.
        npm_config_cache    = '/var/jenkins_home/.npm-cache'
        npm_config_fund     = 'false'
        CI                  = 'true'
    }

    stages {
        stage('Build and Verify') {
            agent any
            options { timeout(time: 20, unit: 'MINUTES') }

            stages {
                stage('Initialize') {
                    steps {
                        script {
                            if (!env.GIT_COMMIT) {
                                error('Git checkout did not provide GIT_COMMIT')
                            }
                            // GIT_COMMIT only exists inside a node block. Keep a copy for the
                            // approval stage and the final post section, which run without one.
                            env.RELEASE_COMMIT = env.GIT_COMMIT
                            env.GIT_SHORT_SHA = env.GIT_COMMIT.take(7)
                            env.BASE_VERSION = sh(
                                script: "sed -n 's/^  \"version\": \"\\(.*\\)\",\$/\\1/p' ${env.APP_DIR}/package.json | head -n1",
                                returnStdout: true
                            ).trim()
                            if (!env.BASE_VERSION) {
                                error("Could not read the version from ${env.APP_DIR}/package.json")
                            }
                            // <semver from package.json>-<first 7 chars of the commit>, e.g. 1.1.0-3f9a2c1
                            env.ARTIFACT_VERSION = "${env.BASE_VERSION}-${env.GIT_SHORT_SHA}"
                            env.IMAGE_TAG = "${env.REGISTRY_PUSH}/${env.IMAGE_NAME}:${env.ARTIFACT_VERSION}"
                            currentBuild.displayName = "#${env.BUILD_NUMBER} ${env.ARTIFACT_VERSION}"

                            echo "Commit           : ${env.GIT_COMMIT}"
                            echo "Artifact version : ${env.ARTIFACT_VERSION}"
                            echo "Fault simulation : ${params.SIMULATE_FAULT}"
                        }
                    }
                }

                stage('Lint') {
                    // Fail fast: style and obvious-bug checks are the cheapest signal, so they run first.
                    // Agent images are pinned: the same Node/npm/Alpine on every run, never a moving `latest`.
                    agent { docker { image 'node:22.11.0-alpine3.20'; reuseNode true } }
                    steps {
                        dir(env.APP_DIR) {
                            sh '''
                                echo "Agent: $(node --version) / npm $(npm --version)"
                                npm ci --prefer-offline --no-audit
                                npm run lint
                            '''
                        }
                    }
                }

                stage('Verify') {
                    // Every branch runs to completion so one build reports every problem.
                    failFast false
                    parallel {
                        stage('Unit Tests') {
                            agent { docker { image 'node:22.11.0-alpine3.20'; reuseNode true } }
                            steps {
                                dir(env.APP_DIR) {
                                    sh 'npm run test:ci'
                                }
                                // The receipt chain tests need no install: pure logic plus injected fakes.
                                dir('serverless/receipt-chain') {
                                    sh 'node --test test/*.test.js'
                                }
                            }
                        }
                        stage('Security Audit') {
                            agent { docker { image 'node:22.11.0-alpine3.20'; reuseNode true } }
                            steps {
                                dir(env.APP_DIR) {
                                    // Fails on any high or critical advisory in what ships in the image.
                                    sh 'npm audit --omit=dev --audit-level=high'
                                }
                            }
                        }
                        stage('Alert Rules') {
                            agent { docker { image 'prom/prometheus:v3.5.0'; args '--entrypoint='; reuseNode true } }
                            steps {
                                sh '''
                                    promtool check rules monitoring/alert-rules.yml
                                    cd monitoring && promtool test rules alert-rules.test.yml
                                '''
                            }
                        }
                        stage('Manifests') {
                            steps {
                                sh '''
                                    for overlay in staging production; do
                                        kubectl kustomize "k8s/overlays/$overlay" > "/tmp/kk-$overlay-$BUILD_NUMBER.yaml"
                                        echo "k8s/overlays/$overlay renders $(grep -c '^kind:' "/tmp/kk-$overlay-$BUILD_NUMBER.yaml") objects"
                                    done
                                    # Same Deployment in both environments: only namespace, replicas, labels and nodePort may differ.
                                    for overlay in staging production; do
                                        grep -vE 'namespace:|replicas:|environment:|nodePort:' "/tmp/kk-$overlay-$BUILD_NUMBER.yaml" \
                                            > "/tmp/kk-$overlay-$BUILD_NUMBER.common"
                                    done
                                    if diff "/tmp/kk-staging-$BUILD_NUMBER.common" "/tmp/kk-production-$BUILD_NUMBER.common"; then
                                        echo "staging and production render the same Deployment and Service"
                                    else
                                        echo "ERROR: the overlays have drifted apart beyond namespace, replicas and nodePort" >&2
                                        exit 1
                                    fi
                                    rm -f /tmp/kk-*-$BUILD_NUMBER.yaml /tmp/kk-*-$BUILD_NUMBER.common
                                    bash -n scripts/deploy.sh scripts/smoke-test.sh
                                '''
                            }
                        }
                    }
                }

                stage('Image') {
                    steps {
                        sh '''
                            docker build \
                                --build-arg APP_VERSION="$ARTIFACT_VERSION" \
                                --build-arg GIT_COMMIT="$GIT_SHORT_SHA" \
                                --build-arg BUILD_NUMBER="$BUILD_NUMBER" \
                                -t "$IMAGE_TAG" "$APP_DIR"
                            docker push "$IMAGE_TAG"
                        '''
                        script {
                            // Deploy by digest, not by tag: a tag can be pushed again, a digest cannot change.
                            def digest = sh(
                                script: "docker inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' \"\$IMAGE_TAG\" | grep \"^\$REGISTRY_PUSH/\$IMAGE_NAME@\" | head -n1 | cut -d@ -f2",
                                returnStdout: true
                            ).trim()
                            if (!digest.startsWith('sha256:')) {
                                error("Could not resolve the pushed digest for ${env.IMAGE_TAG}")
                            }
                            env.IMAGE_DIGEST = digest
                            env.IMAGE_REF = "${env.REGISTRY_PULL}/${env.IMAGE_NAME}@${digest}"
                            echo "Image: ${env.IMAGE_REF}"
                        }
                    }
                }
            }

            post {
                always {
                    junit testResults: "${env.APP_DIR}/reports/junit.xml", allowEmptyResults: true
                }
            }
        }

        stage('Staging') {
            agent any
            options { timeout(time: 10, unit: 'MINUTES') }

            stages {
                stage('Deploy to Staging') {
                    steps {
                        withCredentials([file(credentialsId: env.KUBE_CREDENTIALS_ID, variable: 'KUBECONFIG')]) {
                            script {
                                // Remembered so a failed smoke test can put staging back.
                                env.STAGING_PREVIOUS_IMAGE = sh(
                                    script: "kubectl -n kijani-staging get deploy kk-payments -o jsonpath='{.spec.template.spec.containers[0].image}' 2>/dev/null || true",
                                    returnStdout: true
                                ).trim()
                            }
                            sh '''
                                FAULT_ARGS=""
                                if [ "$SIMULATE_FAULT" = "unready-config" ]; then
                                    FAULT_ARGS="--simulate-fault unready-config"
                                fi
                                # deploy.sh waits for the rollout and rolls back by itself if the pods never become Ready.
                                # Staging gives up after 60s: a healthy pod is Ready in under 10s.
                                ROLLOUT_TIMEOUT=60s scripts/deploy.sh staging "$IMAGE_REF" \
                                    --reason "build #$BUILD_NUMBER, $ARTIFACT_VERSION, automatic staging deploy" $FAULT_ARGS
                            '''
                        }
                    }
                }

                stage('Smoke Test Staging') {
                    steps {
                        sh '''
                            EXPECTED="$ARTIFACT_VERSION"
                            if [ "$SIMULATE_FAULT" = "failing-smoke-test" ]; then
                                echo "FAULT INJECTION ACTIVE: the smoke test will expect a version that is not deployed"
                                EXPECTED="0.0.0-fault"
                            fi
                            scripts/smoke-test.sh "$STAGING_URL" staging "$EXPECTED"
                        '''
                    }
                    post {
                        failure {
                            withCredentials([file(credentialsId: env.KUBE_CREDENTIALS_ID, variable: 'KUBECONFIG')]) {
                                sh '''
                                    if [ -n "$STAGING_PREVIOUS_IMAGE" ]; then
                                        echo "Smoke test failed: returning staging to $STAGING_PREVIOUS_IMAGE"
                                        scripts/deploy.sh staging "$STAGING_PREVIOUS_IMAGE" \
                                            --reason "automatic rollback, smoke test failed for build #$BUILD_NUMBER ($ARTIFACT_VERSION)"
                                    else
                                        echo "Smoke test failed on the first staging deploy: nothing to roll back to"
                                    fi
                                '''
                            }
                        }
                    }
                }
            }
        }

        stage('Approve Production') {
            // Only reached when the staging smoke test passed.
            agent none
            options { timeout(time: 30, unit: 'MINUTES') }
            steps {
                script {
                    def approval = input(
                        id: 'ProductionApproval',
                        message: "Deploy kk-payments ${env.ARTIFACT_VERSION} to production? It passed the staging smoke test.",
                        ok: 'Deploy to production',
                        submitter: 'admin',
                        submitterParameter: 'APPROVER',
                        parameters: [
                            string(
                                name: 'APPROVAL_REASON',
                                defaultValue: '',
                                trim: true,
                                description: 'Required. Why is this release going to production? Name the change and what you checked.'
                            )
                        ]
                    )
                    if (!approval.APPROVAL_REASON || approval.APPROVAL_REASON.length() < 10) {
                        error('Approval refused: a reason of at least 10 characters is required to release to production.')
                    }
                    env.APPROVER = approval.APPROVER
                    env.APPROVAL_REASON = approval.APPROVAL_REASON
                    currentBuild.description = "Approved by ${env.APPROVER}: ${env.APPROVAL_REASON}"
                    echo "APPROVAL RECORDED: ${env.APPROVER}"
                    echo "REASON: ${env.APPROVAL_REASON}"
                }
            }
        }

        stage('Production') {
            agent any
            options { timeout(time: 10, unit: 'MINUTES') }

            stages {
                stage('Deploy to Production') {
                    steps {
                        // Single-quoted sh: the reason is user input and reaches the shell
                        // as an environment variable, never as interpolated script text.
                        sh '''
                            jq -n \
                                --arg build "$BUILD_NUMBER" --arg version "$ARTIFACT_VERSION" --arg commit "$RELEASE_COMMIT" \
                                --arg image "$IMAGE_REF" --arg approver "$APPROVER" --arg reason "$APPROVAL_REASON" \
                                --arg approvedAt "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
                                '{build: $build, version: $version, commit: $commit, image: $image,
                                  approver: $approver, reason: $reason, approvedAt: $approvedAt}' \
                                > approval-record.json
                            cat approval-record.json
                        '''
                        archiveArtifacts artifacts: 'approval-record.json', fingerprint: true
                        withCredentials([file(credentialsId: env.KUBE_CREDENTIALS_ID, variable: 'KUBECONFIG')]) {
                            script {
                                env.PRODUCTION_PREVIOUS_IMAGE = sh(
                                    script: "kubectl -n default get deploy kk-payments -o jsonpath='{.spec.template.spec.containers[0].image}' 2>/dev/null || true",
                                    returnStdout: true
                                ).trim()
                            }
                            sh '''
                                scripts/deploy.sh production "$IMAGE_REF" \
                                    --reason "build #$BUILD_NUMBER, $ARTIFACT_VERSION, approved by $APPROVER: $APPROVAL_REASON"
                            '''
                        }
                    }
                }

                stage('Verify Production') {
                    steps {
                        sh 'scripts/smoke-test.sh "$PRODUCTION_URL" production "$ARTIFACT_VERSION"'
                    }
                    post {
                        failure {
                            withCredentials([file(credentialsId: env.KUBE_CREDENTIALS_ID, variable: 'KUBECONFIG')]) {
                                sh '''
                                    if [ -n "$PRODUCTION_PREVIOUS_IMAGE" ]; then
                                        echo "Production verification failed: returning production to $PRODUCTION_PREVIOUS_IMAGE"
                                        scripts/deploy.sh production "$PRODUCTION_PREVIOUS_IMAGE" \
                                            --reason "automatic rollback, verification failed for build #$BUILD_NUMBER ($ARTIFACT_VERSION)"
                                    fi
                                '''
                            }
                        }
                    }
                }
            }
        }
    }

    post {
        success {
            echo "RELEASED: kk-payments ${env.ARTIFACT_VERSION} is running in staging and production"
            echo "  Image    : ${env.IMAGE_REF}"
            echo "  Approved : ${env.APPROVER} (${env.APPROVAL_REASON})"
        }
        aborted {
            echo "NOT PROMOTED: ${env.JOB_NAME} #${env.BUILD_NUMBER} stopped before production (approval declined, timed out, or build aborted). Production is unchanged."
        }
        failure {
            echo """FAILURE NOTIFICATION: ${env.JOB_NAME} #${env.BUILD_NUMBER} failed.
  Commit  : ${env.RELEASE_COMMIT ?: 'not available'}
  Version : ${env.ARTIFACT_VERSION ?: 'not calculated'} was NOT released to production
  Details : ${env.BUILD_URL}console"""
        }
        changed {
            echo "STATUS CHANGE: ${env.JOB_NAME} went from ${currentBuild.previousBuild?.result ?: 'NONE'} to ${currentBuild.currentResult} at #${env.BUILD_NUMBER}"
        }
    }
}
